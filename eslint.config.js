import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  // zh.js 已冻结、页面不加载（见 src/legacy/i18n.js 开头）
  { ignores: ['dist/', 'coverage/', 'src/legacy/locales/zh.js'] },
  {
    // demo 转来的 JS：先只查未定义的变量（漏写的 import）
    files: ['src/legacy/**/*.js'],
    languageOptions: { sourceType: 'module', globals: globals.browser },
    rules: { 'no-undef': 'error' },
  },
  {
    files: ['**/*.ts'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
  },
);
