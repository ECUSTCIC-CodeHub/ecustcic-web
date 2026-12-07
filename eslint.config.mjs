import js from '@eslint/js'
import vue from 'eslint-plugin-vue'
import globals from 'globals'

export default [
  { ignores: ['src/admin/**', 'src/assets/js/**', 'dist/**', 'docs/**', 'public/**'] },
  js.configs.recommended,
  ...vue.configs['flat/essential'],
  {
    files: ['src/**/*.{js,mjs,vue}'],
    languageOptions: { globals: { ...globals.browser, __BUILD_TIME__: 'readonly' } },
    rules: {
      'vue/multi-word-component-names': 'off',
      'no-unused-vars': ['error', { caughtErrors: 'none' }]
    }
  },
  { files: ['scripts/**/*.js'], languageOptions: { sourceType: 'commonjs', globals: globals.node } },
  { files: ['*.mjs'], languageOptions: { globals: globals.node } },
  { files: ['tests/**/*.mjs'], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
  {
    files: ['edge-functions/**/*.js'],
    languageOptions: { globals: { ...globals.browser, activities_kv: 'readonly' } },
    rules: { 'no-unused-vars': ['error', { caughtErrors: 'none' }] }
  }
]
