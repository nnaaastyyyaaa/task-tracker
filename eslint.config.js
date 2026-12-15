// eslint.config.js
import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';

export default defineConfig([
  globalIgnores(['.stryker-tmp/**', 'reports/**', 'coverage/**', 'frontend/dist/**']),
  {
    files: ['**/*.js'],
    plugins: {
      js,
    },
    extends: ['js/recommended'],
    rules: {
      'no-unused-vars': 'warn',
    },
  },
  {
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },
  {
    files: ['packages/task-board/**/*.js'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@prisma/client',
              message: 'task-board talks to storage only through the TaskStore port.',
            },
            {
              name: '@prisma/adapter-pg',
              message: 'task-board talks to storage only through the TaskStore port.',
            },
            {
              name: 'pg',
              message: 'task-board talks to storage only through the TaskStore port.',
            },
            { name: 'fastify', message: 'task-board must not depend on the HTTP layer.' },
          ],
          patterns: [
            {
              group: ['../../*', '../../**'],
              message: 'task-board must not import anything outside the package.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/**/*.js', 'tests/**/*.js', 'scripts/**/*.js'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/packages/task-board/**'],
              message: "Import the library by name: '@task-tracker/task-board'.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ['scripts/load.js'],
    languageOptions: {
      globals: { __ENV: 'readonly', open: 'readonly' },
    },
  },
]);
