# 数据库规范

homework04 项目的数据库设计规范，Step 1 及之后所有涉及 `model`/`repository`/表结构的实现都要遵守。如果发现规范和实际需求冲突，先在这里改规范再改代码，不要私自绕过。编码相关的规范见 `CLAUDE.md` 的"编码规范"一节，两者不混在一起。

### 1. 命名
- 表名：小写蛇形复数（GORM 默认行为），如 `users` / `posts` / `comments`
- 字段名：`snake_case`，如 `user_id`、`created_at`
- Go 结构体字段：`PascalCase`，`json` tag 用 `snake_case`
- 外键字段命名：`{关联表单数}_id`，如 `user_id`、`post_id`
- 索引命名：普通索引 `idx_表名_字段名`，唯一索引 `uk_表名_字段名`

### 2. 主键与通用字段
- 主键统一用自增 `ID uint`（`gorm:"primaryKey"`），不用 UUID
- 每张表必带 `CreatedAt` / `UpdatedAt`（GORM 自动维护），需要软删除的表加 `DeletedAt gorm.DeletedAt`（当前 User/Post/Comment 均启用软删除）
- 唯一字段（如 `username`、`email`）配合软删除时注意：同一个值被软删除后应可重新注册，必要时联合 `deleted_at` 做唯一索引，而不是让软删除数据永久占用唯一值

### 3. 关联关系：不用物理外键
表之间的关联（`Post.UserID` → `User.ID`、`Comment.PostID` → `Post.ID`、`Comment.UserID` → `User.ID`）**不建数据库物理外键约束**，即 GORM 关联声明时不加 `constraint:OnDelete/OnUpdate`。原因：便于以后分库分表、避免级联删除的性能开销，参照阿里巴巴 Java 开发手册"禁止使用外键与级联"的思路。
- 引用完整性由 `service` 层保证（比如创建评论前先确认 `PostID` 存在）
- 关联字段本身仍要建普通索引（`gorm:"index"`），保证按外键查询的性能
- 父资源被软删除时，若子资源也应随之不可见（如删除文章后其下评论不应再单独可查），由 `service` 层在同一事务里显式级联软删除，不能指望数据库自动级联——这是没有物理外键的直接后果，实现时不要漏掉
- **历史遗留处理记录**：`users`/`posts`/`comments` 表由 homework03 最先建出来（本项目与其共用同一库），homework03 的 GORM 配置没有关闭外键约束自动创建，所以这三张表原本带着 `fk_users_posts`/`fk_posts_comments`/`fk_users_comments` 三个物理外键（规则均为 `NO ACTION`，无级联）。Step 1 实现时已手动 `ALTER TABLE ... DROP FOREIGN KEY` 清除，让数据库实际状态和本文档规范保持一致；`internal/config.InitDatabase` 也已加上 `DisableForeignKeyConstraintWhenMigrating: true`，之后的 `AutoMigrate` 不会再自动建物理外键。若未来又发现类似的历史外键，按同样方式清理并在这里记一笔
- **历史遗留处理记录（续）**：`users.total_post` 是 homework03 遗留字段，原本 `NOT NULL` 且无默认值，本项目的 `User` model 没有这个字段，INSERT 语句不会带上它，导致在 MySQL 严格模式下建用户直接报错 `Field 'total_post' doesn't have a default value`。Step 2 实现时已 `ALTER TABLE users MODIFY total_post INT UNSIGNED NOT NULL DEFAULT 0` 修复，不影响 homework03（它一直显式赋值）。以后如果再遇到 homework03 遗留的 `NOT NULL` 且无默认值的字段，同样按"加默认值"处理，不要往本项目的 model 里加对应字段

### 4. 字段类型
- 字符集统一 `utf8mb4`
- 字符串显式指定长度：短文本（用户名、邮箱、标题）用 `varchar` + `size`，正文/评论内容等长文本用 `text`
- 布尔字段用 Go `bool`（映射为 `tinyint(1)`）
- 禁止 `SELECT *`：Repository 列表查询要显式 `Select` 需要的字段，尤其是分页接口

### 5. 分页
- 统一 `page`（从 1 开始）+ `page_size`（默认 10，上限 100）分页参数
- 所有列表接口必须分页，不允许无条件全表返回

### 6. 迁移
- 继续用 `config.InitDatabase(cfg, models...)` 里的 `AutoMigrate`，模型改动即结构变更；不手动改线上表结构，也不引入 golang-migrate（已在项目计划里定过）
