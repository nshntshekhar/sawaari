import base from '../eslint.config.mjs';

export default [
  ...base,
  {
    files: ['App.tsx', 'src/**/*.{ts,tsx}'],
    languageOptions: {
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: {
        console: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
        setInterval: 'readonly',
        clearInterval: 'readonly',
        process: 'readonly',
        __DEV__: 'readonly',
      },
    },
  },
];
