// eslint.config.mjs — code rules for the whole project (server + client). Run: npm run lint  (npm run lint:fix corrects what it can)
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
    { ignores: ['**/dist/**', '**/node_modules/**', 'tools/**', 'client/public/**', '*.mjs'] },
    js.configs.recommended,
    ...tseslint.configs.recommended,
    {
        rules: {
            '@typescript-eslint/no-explicit-any': 'off',          // API rows are typed loosely on purpose
            '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true }],
            '@typescript-eslint/no-require-imports': 'off',
            'no-empty': ['warn', { allowEmptyCatch: true }],
            'prefer-const': 'warn',
            eqeqeq: ['error', 'smart'],
            '@typescript-eslint/no-namespace': ['error', { allowDeclarations: true }],   // declare global { namespace Express }
        },
    },
    { files: ['server/**/*.ts'], languageOptions: { globals: globals.node } },
    {
        files: ['client/**/*.{ts,tsx}'],
        languageOptions: { globals: globals.browser },
        plugins: { 'react-hooks': reactHooks },
        rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'off' },
    },
    prettier,
);
