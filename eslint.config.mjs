import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'playwright-report', 'test-results', 'dev-dist'] },

  js.configs.recommended,
  ...tseslint.configs.recommended,

  // src/ — the browser app
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: { ecmaVersion: 2020, globals: globals.browser },
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }]
    }
  },

  // api/ — Vercel Edge Functions
  {
    files: ['api/**/*.ts'],
    languageOptions: { ecmaVersion: 2020, globals: { ...globals.node, ...globals.browser } }
  },

  // e2e/ + config files — plain Node
  {
    files: ['e2e/**/*.ts', '*.config.ts'],
    languageOptions: { ecmaVersion: 2020, globals: globals.node }
  },

  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }]
    }
  }
)
