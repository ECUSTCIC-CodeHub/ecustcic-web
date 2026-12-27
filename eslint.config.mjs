import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import astro from 'eslint-plugin-astro'
import react from 'eslint-plugin-react'
import reactHooks from 'eslint-plugin-react-hooks'

export default [
  {
    ignores: ['dist/**', 'docs/**', 'public/**', 'node_modules/**', '.astro/**', '.edgeone/**', 'cloud-functions/**', 'edge-functions/**']
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...astro.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}', 'tests/**/*.{mjs,ts}'],
    languageOptions: {
      globals: { ...globals.browser, ...globals.node }
    },
    plugins: {
      react,
      'react-hooks': reactHooks
    },
    settings: { react: { version: '19.0' } },
    rules: {
      ...react.configs.recommended.rules,
      ...reactHooks.configs.recommended.rules,
      'react/react-in-jsx-scope': 'off',
      'react/prop-types': 'off',
      // 数据加载与 URL 同步都在挂载/参数变化时进行，属于与外部系统同步的正常写法
      'react-hooks/set-state-in-effect': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { caughtErrors: 'none', argsIgnorePattern: '^_' }]
    }
  },
  {
    files: ['scripts/**/*.mjs', 'astro.config.mjs', 'docs/astro.config.mjs'],
    languageOptions: { globals: globals.node }
  },
  {
    files: ['edge-functions/**/*.js', 'cloud-functions/**/*.js'],
    languageOptions: { globals: { ...globals.browser, activities_kv: 'readonly' } }
  }
]
