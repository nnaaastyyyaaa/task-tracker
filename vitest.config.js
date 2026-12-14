import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig(() => {
  return {
    test: {
      exclude: [...configDefaults.exclude, '**/.stryker-tmp/**'],
      coverage: {
        provider: 'v8',
        reporter: ['text', 'html', 'lcov'],
        include: [
          'src/modules/**/*.js',
          'src/utils/*.js',
          'packages/task-board/src/**/*.js',
        ],
        thresholds: {
          'packages/task-board/src/**': {
            statements: 100,
            branches: 100,
            functions: 100,
            lines: 100,
          },
        },
      },
    },
  };
});
