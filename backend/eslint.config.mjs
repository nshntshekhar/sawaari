import base from '../eslint.config.mjs';

export default [
  ...base,
  {
    files: ['src/**/*.ts', 'test/**/*.ts'],
    languageOptions: {
      parserOptions: { project: false },
      globals: { process: 'readonly', console: 'readonly', __dirname: 'readonly' },
    },
    rules: {
      // NestJS providers are classes; empty constructors with parameter
      // properties are the DI mechanism, not dead code.
      '@typescript-eslint/no-empty-function': ['error', { allow: ['constructors'] }],

      // Off for this package on purpose. NestJS reads constructor parameter
      // and @Body() types from emitDecoratorMetadata, which only sees VALUE
      // imports — rewriting a DTO or an injected class to `import type`
      // silently removes it from the emitted JS, and the ValidationPipe then
      // stops validating that endpoint. TypeScript elides genuinely unused
      // type imports anyway. The rule stays on in shared/ and mobile/.
      '@typescript-eslint/consistent-type-imports': 'off',
    },
  },
  {
    files: ['test/**/*.ts'],
    languageOptions: {
      globals: {
        describe: 'readonly',
        it: 'readonly',
        expect: 'readonly',
        beforeAll: 'readonly',
        beforeEach: 'readonly',
        afterAll: 'readonly',
        afterEach: 'readonly',
        jest: 'readonly',
      },
    },
  },
];
