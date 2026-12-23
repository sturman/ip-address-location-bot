import type { Config } from 'jest';

const config: Config = {
  testEnvironment: 'node',
  transform: {
    '^.+\\.tsx?$': [
      '@swc/jest',
      {
        jsc: { parser: { syntax: 'typescript', decorators: true }, target: 'es2022' },
        module: { type: 'commonjs' },
      },
    ],
  },
  moduleFileExtensions: ['ts', 'js', 'cjs', 'json'],
  testRegex: '.*\\.spec\\.ts$',
  collectCoverageFrom: ['./**/src/**/*.ts'],
  passWithNoTests: true,
  coveragePathIgnorePatterns: ['jest.config.ts', '.spec.ts$'],
  coverageDirectory: 'coverage',
  clearMocks: true,
  coverageReporters: ['cobertura', 'text', 'lcov', 'html'],
  reporters: [['github-actions', { silent: false }], 'summary'],
};

export default config;
