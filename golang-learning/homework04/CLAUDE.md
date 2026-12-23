# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目简介

一个个人博客后端微服务：Gin（HTTP）+ GORM（MySQL 8.x）+ JWT 鉴权，配有 Swagger 文档、结构化日志和单元测试。模块名 `homework04`，Go 1.26。

这是 `golang-learning/` 下多个同级项目之一（`homework01`~`homework04`），每个都是独立的 Go module，各自在自己的目录下 —— 所有 Go 命令都要在 `homework04/` 目录内执行，而不是仓库根目录。

## 常用命令

```
go build ./...              # 编译全部代码
go run ./cmd/server          # 启动 API 服务（读取 .env，连接 MySQL，监听 $SERVER_PORT）
go vet ./...
go test ./...                 # 运行全部测试
go test ./internal/service/... -run TestAuthService_Login -v   # 运行单个/一组测试（按前缀匹配）
go mod tidy                    # 增删依赖后同步 go.mod/go.sum
swag init -g cmd/server/main.go -o docs   # 改了 handler 里的 @swag 注释后重新生成 docs/
```

没有 Makefile，直接用上面的 `go` 命令。`swag` 是外部 CLI（`go install github.com/swaggo/swag/cmd/swag@latest` 装到 `$GOPATH/bin`），不是本项目的依赖。`docs/docs.go`/`swagger.json`/`swagger.yaml` 是生成产物，但 `cmd/server/main.go` 用 `_ "homework04/docs"` 引用它，**必须提交到仓库**（不是可丢弃的构建缓存）——改完 handler 的 swag 注释一定要重新跑 `swag init` 并把 `docs/` 的变更一起提交，否则文档和代码会不一致。

## 配置

配置通过 `internal/config.Load()`（见 `internal/config/config.go`）从模块根目录的 `.env` 文件加载，环境变量作为兜底/覆盖。关键变量：`SERVER_PORT`、`DB_HOST/PORT/USER/PASSWORD/NAME`、`JWT_SECRET`、`JWT_EXPIRE_HOUR`、`LOG_LEVEL`、`LOG_FILE`。`.env` 已被根目录 `.gitignore` 忽略，但本地存在；`.env.example` 已提交到仓库，列出了所有变量和占位值，新拉这个仓库时照着它建 `.env`。

**数据库与同级的 `homework03` 项目共用** —— 两者指向同一个 MySQL 实例/库（`golang_blog`）。`internal/config.InitDatabase` 会对传入的 model 执行 `AutoMigrate`，所以在这里改动 model 会影响 `homework03` 读写的表。改字段/删字段前先看看 `homework03/models/*.go` 里是否也用到同名表结构。`AutoMigrate` 只加字段/加索引、不会删字段，所以 `users.total_post`、`posts.comment_status` 这两个 homework03 遗留的字段还在表里，本项目的 `model` 没有对应字段，不用管它们。

## 架构

`internal/` 下是标准的分层/微服务结构，入口在 `cmd/server/main.go`：

```
internal/
  config/       # .env 加载 + gorm.Open/AutoMigrate（config.DB 是全局 *gorm.DB）
  model/        # GORM 模型（User/Post/Comment）
  dto/          # handler 的请求/响应结构体，与 model 分开
  repository/   # 数据访问层，只导出具体 struct + 构造函数，不声明接口（接口按"调用方定义"声明在 service 包内）
  service/      # 业务逻辑，依赖 repository 接口（而非具体结构体）
  handler/      # Gin handler + swag 注释
  middleware/   # jwt_auth、请求日志、panic 恢复
  router/       # 把 handler + middleware 组装进 gin 路由分组
  pkg/
    errors/     # AppError 类型 + 错误码，统一错误处理
    response/   # 统一 {code, message, data} JSON 响应结构
    jwtutil/    # token 生成/解析
    logger/     # logrus 配置（控制台 + lumberjack 滚动文件）
```

和 `homework03` 相比，以下约定是团队特意做出的改变：
- **Repository 是接口化的。** service 依赖自己包内声明的小接口，而非直接依赖 `repository` 包的具体 struct 或 `*gorm.DB`，这样 `service` 层单测可以用 `testify/mock` 而不用连真实数据库；接口在 `service` 包声明，`repository` 包本身不声明接口（细节见"编码规范"第 3 条）。
- **测试文件与源码同目录**，命名 `_test.go`（Go 惯例），不再像 `homework03` 那样放在单独的 `test/` 包里 —— 这得益于 repository mock 化后不再需要 `homework03` 那种"判断当前目录是不是 `test/`，是的话就 chdir 上一级"的技巧（可参考 `homework03/configs/envconfig.go` 里被替代掉的写法）。
- **用 AutoMigrate，不用 golang-migrate** —— 表结构变更通过把 model 结构体传入 `config.InitDatabase(cfg, models...)` 在启动时应用，没有版本化的迁移文件。

日志：`logrus` 只在 `internal/pkg/logger.Init()` 里配置一次（设置全局 logger，输出同时写到 stdout 和带滚动切割的 `logs/app.log`），其他地方直接调 `logrus.X(...)`，不用到处传 logger 实例。

## 数据库规范

表命名、字段命名、主键策略、不用物理外键、字段类型、分页、迁移方式等数据库相关规范，完整写在 `docs/DATABASE_CONVENTIONS.md`，实现 `model`/`repository`/表结构相关代码之前先看一遍。**不要把数据库规范和下面的编码规范混着写或混着看**——这是两类不同的约定，各自维护在各自的地方。这里只重申一条最容易习惯性违反的规则：表之间的关联不建数据库物理外键约束，引用完整性由 `service` 层保证。

## 编码规范

来源：国内一线大厂（阿里/腾讯/字节等）技术分享里反复出现的共性规则，叠加 Go 社区公认标准——官方 [Effective Go](https://go.dev/doc/effective_go) / [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments)、[Uber Go 语言编码规范中文版](https://github.com/xxjwxc/uber_go_guide_cn)。大厂共性之外、社区存在多种流派的细节，按社区共识（以 Uber 规范为主）取舍。这是本项目编码时的硬约定，和上面的数据库规范分开维护、分开遵守。

### 1. 格式与工具链（不可协商）
- 提交前必须过 `gofmt`/`goimports`（import 分三组：标准库 / 第三方 / 项目内部，组间空行隔开）
- `go vet ./...` 必须无警告
- 引入 `golangci-lint`（Step 11 落地配置文件），聚合 `staticcheck`/`errcheck`/`unused`/`gosimple` 等
- 禁止用 `//nolint` 绕过检查，除非注释写明具体原因

### 2. 命名规范
- 包名全小写、不加下划线/驼峰，避免 `common`/`util`/`helper`/`base` 这类无信息量的包名（Uber 规范明确反对）——包名要说明"这个包是干什么的"
- 文件名 `snake_case`
- 导出标识符：`PascalCase`，且必须有以该名称开头的注释（`// User 表示...`），Go 官方硬性约定
- 非导出：`camelCase`；单字母/缩写变量只在作用域很小时可用（如循环体内的 `i`/`err`），作用域越大命名越要完整
- `interface` 命名：单方法接口用"方法名+er"（如 `Reader`），多方法接口用领域名；具体见下面第 3 条"接口由调用方定义"落地到本项目时的规则
- 常量统一 `PascalCase`（如 `MaxPageSize`），不用全大写下划线风格

### 3. 接口设计
- **面向接口编程，且接口由调用方（consumer）定义，不由实现方定义**：`service` 层需要什么方法就在 `service` 包里声明 `interface`，`repository` 只需返回满足该接口的具体类型——这是 Go 社区公认的 "accept interfaces, return structs" 原则，能避免不必要的大接口和循环依赖
- 接口尽量小、职责单一，优先拆成多个小接口而不是一个大而全的接口
- 不要为了"可能要 mock"就给所有东西都套接口；只在真正需要多态、或需要在测试里替换实现的边界（如本项目的 `repository`）上定义接口
- **本项目的具体落地**：`internal/repository` 包只导出具体 struct（`UserRepository`/`PostRepository`/`CommentRepository`）和对应的 `NewXxxRepository(db *gorm.DB) *XxxRepository` 构造函数，**不**在 `repository` 包里声明任何接口。`service` 包按自己需要声明一个包内私有的小接口（如 `type userRepository interface { FindByID(...); Create(...); ... }`），`repository.UserRepository` 结构体天然满足它（Go 隐式接口实现，无需显式声明）。这样两个包里都能叫 `UserRepository`（一个是 struct、一个是 interface）也不会冲突，因为分属不同包的命名空间。类比标准库 `database/sql`：接口定义在使用方（`database/sql`）一侧，具体的 MySQL/Postgres 驱动包只管实现方法，本项目的 `service` 包相当于 `database/sql`，`repository` 包相当于具体驱动

### 4. 错误处理
- 错误信息小写开头、不加句号结尾（如 `"user not found"` 而非 `"User not found."`）——Go 官方 Code Review Comments 的硬性要求
- `error` 永远是函数签名的最后一个返回值，命名为 `err`
- 用 `fmt.Errorf("...: %w", err)` 做错误链包装，用 `errors.Is`/`errors.As` 判断，不直接 `==` 比较或做字符串匹配
- 禁止用 `panic` 处理正常业务错误流程（只在真正不可恢复的程序错误、启动初始化失败等场景使用，且要在合适层级 `recover`）
- 业务错误码用独立于 HTTP 状态码的 5 位数字，按模块分段：`10000`-`10999` 用户模块，`20000`-`20999` 文章模块，`30000`-`30999` 评论模块，`40000`-`40999` 通用/参数校验/鉴权错误；HTTP 状态码仍按语义返回（200/400/401/403/404/500），两者不互斥（如文章不存在返回 `404` + `code=20001`）
- `pkg/errors` 定义 `AppError{Code int, Message string, Err error}`，`service` 层用 `errors.New(code, msg)`/`errors.Wrap(err, code, msg)` 返回业务错误；`handler` 统一走 `pkg/response.Fail(c, err)` 转换响应，不允许在 handler 里手写 `c.JSON` 拼错误结构
- 统一响应结构 `pkg/response`：`Success(c, data)` / `Fail(c, err)` / `PageSuccess(c, list, total, page, pageSize)`，响应体固定为 `{ "code": int, "message": string, "data": any }`，成功固定 `code=0`

### 5. 并发规范
- 每个 `goroutine` 必须有明确的退出机制，用 `context.Context` 控制生命周期，禁止启动后"扔了不管"造成泄漏
- `context.Context` 作为函数第一个参数，命名为 `ctx`，不放进 struct 字段里长期持有
- `sync.Mutex`/`sync.WaitGroup` 用值类型嵌入或字段，不用指针包裹（零值即可用）；锁的粒度尽量小，避免持锁期间做 I/O

### 6. 分层与依赖方向
- `handler → service → repository → model`，单向依赖，不允许反向或跨层调用
- `dto` 只用在 `handler` ⇄ `service` 边界；`repository`/`service` 内部用 `model`
- `handler` 绝不能把 `model` 直接序列化返回给客户端（避免泄露密码哈希等字段、避免前端强绑定表结构）——一律经过 `dto`

### 7. 日志规范
- 统一用 `logrus`，其他包直接调 `logrus.X(...)`/`logrus.WithFields(...)`，不用到处传 logger 实例（配置只在 `internal/pkg/logger.Init()` 里做一次）
- 错误日志带上下文字段（至少 `user_id`，登录态场景），**禁止把密码、JWT token 等敏感信息写入日志**
- 用 middleware 记录每个请求的 method/path/status/耗时/client_ip

### 8. 测试规范
- `Repository` 定义为接口，`service` 层单测用 `testify/mock` 隔离数据库，不连真实 MySQL
- 测试文件与被测代码同目录 `_test.go`，命名 `TestXxxService_MethodName_Scenario`
- 优先 table-driven 写法；公共前置逻辑封装成 helper 并调用 `t.Helper()`
- 断言统一用 `testify/assert`（需要中断执行的前置条件用 `require`）

### 9. 参数校验
- `dto` 用 gin `binding` tag 做基础校验（`required`/`min`/`max`/`email` 等）
- 需要查库才能验证的规则（用户名唯一性、密码强度等业务规则）放到 `service` 层
- 所有 `dto` 的 JSON 字段用 `camelCase`（如 `userId`、`createdAt`），和数据库的 `snake_case` 字段名不一致——**每个 `dto` 字段都必须显式写 `json` tag**，不能依赖 Go 默认的 `PascalCase` 序列化，也不能直接把 `model` 拿去序列化（这点和第 6 条"不能把 model 直接返回"是同一个原因）

### 10. 注释与文档语言
- 所有注释、文档（包括本文件、`docs/` 下的说明文件）一律用中文写，只有 Go 语义要求的标识符（包名/函数名/变量名等）保留英文
- 导出符号注释以符号名开头（如 `// User 表示...`），说明"为什么"而不是简单复述代码在做什么

### 11. 其他社区共识
- 尽量少用全局可变状态；本项目里 `config.DB` 是刻意保留的例外（简化初期开发），后续如引入依赖注入应优先消除
- 避免滥用 `interface{}`/`any` 和反射，能用具体类型解决的不用反射
- `defer` 主要用于资源释放（关闭连接/文件/锁），不要在长循环体内堆积 `defer`
- Git 提交延续 homework01~03 已有风格：简洁中文描述提交内容，不强制 Conventional Commits 前缀

## 业务设计要点

编码开始前确认过的、会直接体现在 model/接口设计里的业务决策：
- **评论不支持嵌套回复**：`Comment` 只关联 `PostID`/`UserID`，不设 `ParentID`，平铺结构
- **用户分角色**：`User` 需要 `Role` 字段（如 `user`/`admin`），管理员可管理任意用户的文章/评论，普通用户只能管理自己的；权限中间件/service 层判断要同时检查"是否本人"和"是否 admin"
- **JWT**：payload 至少包含 `user_id`/`username`/`role`/`exp`/`iat`；v1 版本不做 refresh token、不做黑名单，用较短的过期时间（`.env` 的 `JWT_EXPIRE_HOUR`）兜底安全性，"登出"在前端丢弃 token 即可，后续如需强制失效再引入 Redis 黑名单
- **密码规则**：最少 8 位，不强制特殊字符/大小写组合
- **路径参数命名要全局唯一**：gin 的路由树不允许同一路径位置出现两个不同名字的通配符——`/posts/:id` 和 `/posts/:postId/comments` 会直接 panic（`conflicts with existing wildcard`）。所以所有引用"文章自身 ID"的路径参数统一叫 `:postId`（`PostHandler` 的 Detail/Update/Delete 都是），不用 `:id`；评论自身 ID 才用 `:id`（`/comments/:id`）。这个坑在 Step 8 整合路由时才会暴露，Step 7 写评论接口时的冒烟测试提前踩到了，已经改掉

## 当前进度

Step 0-10 均已完成：启动骨架、model、repository、统一错误处理/响应、JWT 认证、用户/文章/评论三个模块的完整接口、路由整合（服务可以真正跑起来对外提供接口）、Swagger 文档、`internal/service` 和 `pkg/{errors,jwtutil,response}` 的单元测试（mock repository，不连真实数据库）。

只剩 Step 11（联调收尾）：`go build`/`go vet`/`go test` 已经常规性地保持全绿，剩下的是走一遍 Swagger UI 手动核对端到端体验、检查日志与错误响应格式、视需要补 README。
