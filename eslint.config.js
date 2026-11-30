import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/** Forbidden everywhere in src: anything that could claim audio focus, haptics, or native dialogs. */
const forbiddenSyntax = [
  {
    selector: "MemberExpression[property.name='vibrate']",
    message: 'Vibration/haptics are out of scope (SPEC §1.4).',
  },
  {
    selector: "MemberExpression[property.name='mediaSession']",
    message: 'The Media Session API claims audio focus (SPEC R1).',
  },
  {
    selector:
      "CallExpression[callee.property.name='createElement'][arguments.0.value=/^(audio|video)$/]",
    message: '<audio>/<video> elements claim audio focus (SPEC R1).',
  },
  {
    selector: "NewExpression[callee.name='Audio']",
    message: 'HTMLAudioElement claims audio focus (SPEC R1).',
  },
  {
    selector:
      "CallExpression[callee.object.name='window'][callee.property.name=/^(alert|confirm|prompt)$/]",
    message: 'Use the in-page dialog, never window.alert/confirm/prompt.',
  },
];

const forbiddenGlobals = [
  'alert',
  'confirm',
  'prompt',
  'Audio',
  'HTMLAudioElement',
  'MediaMetadata',
];

/** engine/ and modes/ are pure: no DOM, no wall clock, no timers (SPEC §4 layering rule). */
const pureGlobals = [
  ...forbiddenGlobals,
  'window',
  'document',
  'navigator',
  'localStorage',
  'performance',
  'setTimeout',
  'setInterval',
  'requestAnimationFrame',
];

const pureImports = {
  patterns: [
    {
      group: ['**/ui/**', '**/platform/**', '**/audio/**'],
      message: 'engine/ and modes/ must not import ui/, platform/ or audio/.',
    },
  ],
};

export default defineConfig(
  { ignores: ['dist/**', 'coverage/**', 'node_modules/**', '.idea/**'] },
  js.configs.recommended,
  tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { ignoreRestSiblings: true, argsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['**/*.{js,mjs}'],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['src/**/*.ts'],
    languageOptions: { globals: globals.browser },
    rules: {
      'no-restricted-syntax': ['error', ...forbiddenSyntax],
      'no-restricted-globals': ['error', ...forbiddenGlobals],
    },
  },
  {
    files: ['src/engine/**/*.ts', 'src/modes/**/*.ts'],
    rules: {
      'no-restricted-globals': ['error', ...pureGlobals, 'Date'],
      'no-restricted-imports': ['error', pureImports],
    },
  },
  {
    // Appendix A is copied verbatim and must not be edited. TS 6's DOM lib already includes
    // 'interrupted' in AudioContextState, which makes the module's defensive cast redundant.
    files: ['src/audio/**/*.ts'],
    rules: {
      '@typescript-eslint/no-unnecessary-type-assertion': 'off',
    },
  },
  {
    // SystemClock is the single sanctioned wall-clock read (SPEC §5.1).
    files: ['src/engine/clock.ts'],
    rules: {
      'no-restricted-globals': ['error', ...pureGlobals],
    },
  },
);
