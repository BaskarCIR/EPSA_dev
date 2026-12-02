import path from 'path';
import react from '@vitejs/plugin-react-swc';
import { defineConfig } from 'vitest/config';

const componentSetup = ['./src/test/setup/componentMocks.ts'];
const unitSetup = ['./src/test/setup/firebaseMocks.ts'];

export default defineConfig({
  plugins: [react()],
  fileParallelism: false,
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['src/test/**/*.test.ts'],
          environment: 'node',
          setupFiles: unitSetup,
          pool: 'forks',
          poolOptions: { forks: { singleFork: true } },
        },
      },
      {
        extends: true,
        test: {
          name: 'smoke',
          include: ['src/test/smoke/**/*.test.tsx'],
          environment: 'happy-dom',
          setupFiles: componentSetup,
          testTimeout: 60000,
          pool: 'forks',
          poolOptions: { forks: { isolate: true } },
          maxWorkers: 1,
        },
      },
      {
        extends: true,
        test: {
          name: 'components',
          include: ['src/test/**/*.test.tsx'],
          environment: 'happy-dom',
          setupFiles: componentSetup,
        },
      },
      {
        extends: true,
        test: {
          name: 'regression',
          include: ['src/test/regression/**/*.test.tsx'],
          environment: 'happy-dom',
          setupFiles: componentSetup,
          testTimeout: 60000,
          pool: 'forks',
          poolOptions: { forks: { singleFork: true } },
          maxWorkers: 1,
        },
      },
      {
        extends: true,
        test: {
          name: 'accessibility',
          include: ['src/test/a11y/**/*.test.tsx'],
          environment: 'happy-dom',
          setupFiles: componentSetup,
          testTimeout: 30000,
          pool: 'forks',
          poolOptions: { forks: { isolate: true } },
          maxWorkers: 1,
        },
      },
      {
        extends: true,
        test: {
          name: 'performance',
          include: ['src/test/perf/**/*.test.tsx'],
          environment: 'happy-dom',
          setupFiles: componentSetup,
          testTimeout: 90000,
          pool: 'forks',
          poolOptions: { forks: { isolate: true } },
          maxWorkers: 1,
        },
      },
    ],
  },
});
