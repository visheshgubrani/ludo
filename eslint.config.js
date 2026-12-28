const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

const sharedRuntimePackages = [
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
];

const nodeBuiltinPackages = [
  'node:*',
  'assert',
  'buffer',
  'child_process',
  'cluster',
  'crypto',
  'dgram',
  'dns',
  'events',
  'fs',
  'fs/*',
  'http',
  'http2',
  'https',
  'net',
  'os',
  'path',
  'process',
  'readline',
  'stream',
  'timers',
  'tls',
  'url',
  'util',
  'worker_threads',
  'zlib',
];

function dirPatterns(dirs) {
  return dirs.flatMap((dir) => [
    `@/${dir}`,
    `@/${dir}/*`,
    `src/${dir}`,
    `src/${dir}/*`,
    `../${dir}`,
    `../${dir}/*`,
    `../**/${dir}`,
    `../**/${dir}/*`,
  ]);
}

const engineForbiddenDirs = ['app', 'screens', 'components', 'state', 'storage', 'theme', 'protocol', 'server'];
const protocolForbiddenDirs = ['app', 'screens', 'components', 'state', 'storage', 'theme', 'server'];

module.exports = defineConfig([
  expoConfig,
  {
    ignores: [
      'dist/*',
      '.expo/*',
      'node_modules/*',
      'server/.wrangler/*',
      'server/worker-configuration.d.ts',
      'server/dist/*',
      'server/node_modules/*',
    ],
  },
  {
    files: ['src/engine/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: sharedRuntimePackages,
              message: 'src/engine/ must stay pure TypeScript with zero React, React Native, or Expo imports.',
            },
            {
              group: nodeBuiltinPackages,
              message: 'src/engine/ must stay runtime-agnostic with zero Node.js built-in imports.',
            },
            {
              group: dirPatterns(engineForbiddenDirs),
              message: 'src/engine/ must not import from UI, state, storage, theme, protocol, or server modules.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/protocol/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: sharedRuntimePackages,
              message: 'src/protocol/ must stay pure TypeScript with zero React, React Native, or Expo imports.',
            },
            {
              group: nodeBuiltinPackages,
              message: 'src/protocol/ must stay runtime-agnostic with zero Node.js built-in imports.',
            },
            {
              group: dirPatterns(protocolForbiddenDirs),
              message: 'src/protocol/ must not import from UI, state, storage, theme, or server modules.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['server/**/*.{ts,tsx}'],
    rules: {
      'import/no-unresolved': [
        'error',
        {
          ignore: ['^cloudflare:'],
        },
      ],
    },
  },
]);
