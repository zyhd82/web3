import { createTheme } from '@mui/material/styles';
import { red } from '@mui/material/colors';

// Create a theme instance (avoid online Google Fonts fetch during offline/CI builds).
const theme = createTheme({
  palette: {
    primary: {
      main: '#556cd6',
    },
    secondary: {
      main: '#19857b',
    },
    error: {
      main: red.A400,
    },
  },
  typography: {
    fontFamily: "'Roboto', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  },
});

export default theme;
