const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

const engineForbiddenPatterns = [
  {
    group: [
      'react',
      'react/*',
      'react-dom',
      'react-native',
      'react-native/*',
      'react-native-*',
      '@react-native*',
      'expo',
      'expo-*',
      '@expo/*',
    ],
    message: 'src/engine/ must stay pure TypeScript with zero React, React Native, or Expo imports.',
  },
  {
    group: [
      '@/app',
      '@/app/*',
      '@/screens',
      '@/screens/*',
      '@/components',
      '@/components/*',
      '@/state',
      '@/state/*',
      '@/storage',
      '@/storage/*',
      '@/theme',
      '@/theme/*',
      '../app',
      '../app/*',
      '../screens',
      '../screens/*',
      '../components',
      '../components/*',
      '../state',
      '../state/*',
      '../storage',
      '../storage/*',
      '../theme',
      '../theme/*',
      '../../app',
      '../../app/*',
      '../../screens',
      '../../screens/*',
      '../../components',
      '../../components/*',
      '../../state',
      '../../state/*',
      '../../storage',
      '../../storage/*',
      '../../theme',
      '../../theme/*',
    ],
    message: 'src/engine/ must not import from UI, state, storage, or theme modules.',
  },
];

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', '.expo/*', 'node_modules/*'],
  },
  {
    files: ['src/engine/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: engineForbiddenPatterns,
        },
      ],
    },
  },
]);
