// @ts-check

import eslint from "@eslint/js";
import eslintConfigPrettier from "eslint-config-prettier";
import globals from "globals";
import path from "node:path";
import { fileURLToPath } from "node:url";
import tseslint from "typescript-eslint";

const tsconfigRootDir = path.dirname(fileURLToPath(new URL(import.meta.url)));

export default [
    {
        languageOptions: {
            parserOptions: {
                tsconfigRootDir,
            },
        },
    },

    {
        ignores: [
            "**/node_modules/**",
            "**/dist/**",
            "**/build/**",
            "**/make/**",
            "tsunami/frontend/scaffold/**",
            "docs/.docusaurus/**",
        ],
    },

    {
        files: ["frontend/**/*.{ts,tsx}", "emain/**/*.{ts,tsx}"],
        languageOptions: {
            parserOptions: {
                tsconfigRootDir,
                project: "./tsconfig.json",
            },
        },
    },

    {
        // *.test.node.ts 是 node --test 侧用例，tsconfig.json 有意 exclude 它们
        // （不进 tsc 项目），这里必须摘掉 type-aware project 解析，
        // 否则 parser 报 file not found in project 解析失败。
        files: ["emain/**/*.test.node.ts"],
        languageOptions: {
            parserOptions: {
                project: false,
            },
        },
    },

    {
        files: ["docs/**/*.{ts,tsx}"],
        languageOptions: {
            parserOptions: { tsconfigRootDir, project: "./docs/tsconfig.json" },
        },
    },

    eslint.configs.recommended,
    ...tseslint.configs.recommended,

    {
        rules: {
            "@typescript-eslint/no-explicit-any": "off",
        },
    },

    {
        files: ["emain/**/*.ts", "electron.vite.config.ts", "**/*.cjs", "eslint.config.js", "docs/babel.config.js"],
        languageOptions: {
            globals: {
                ...globals.node,
            },
        },
    },

    {
        files: ["**/*.js", "**/*.cjs"],
        rules: {
            "@typescript-eslint/no-require-imports": "off",
        },
    },

    {
        rules: {
            "@typescript-eslint/no-unused-vars": [
                "warn",
                {
                    argsIgnorePattern: "^(_[a-zA-Z0-9_]*|e|get)$",
                    varsIgnorePattern: "^(_[a-zA-Z0-9_]*|dlog|e)$",
                    caughtErrorsIgnorePattern: "^(_[a-zA-Z0-9_]*|e)$",
                },
            ],
            "prefer-const": "warn",
            "no-empty": "warn",
        },
    },

    {
        files: ["frontend/app/store/services.ts"],
        rules: {
            "@typescript-eslint/no-unused-vars": "off",
            "prefer-rest-params": "off",
        },
    },

    eslintConfigPrettier,
];
