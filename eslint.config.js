// Kiểm tra mã (C10 soát luồng, 24/12): chạy `npm run lint`; GitHub chạy ở mỗi PR (workflow lint.yml).
// Chỉ bật các luật bắt lỗi thật (dùng sai hook, biến chưa khai báo…), không bật luật kiểu dáng.
import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'supabase', 'public', '**/*.d.ts'] },
  {
    files: ['src/**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: { ecmaVersion: 2022, globals: globals.browser },
    linterOptions: { reportUnusedDisableDirectives: 'off' },   // mã cũ có chú thích tắt exhaustive-deps (luật này đang tắt)
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      '@typescript-eslint/no-unused-expressions': ['error', { allowShortCircuit: true, allowTernary: true }],
      'no-useless-escape': 'warn',
      'prefer-const': ['error', { destructuring: 'all' }],
    },
  },
)
