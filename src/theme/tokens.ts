export const colors = {
  tabletop: '#EFE4CE',
  tabletopEdge: '#D8C5A0',
  boardSurface: '#FFFBF2',
  boardShadow: '#6A4E23',
  ink: '#2A2118',
  inkMuted: '#6B5B4B',
  red: '#D64045',
  redDark: '#A82A2E',
  redSoft: '#F8DADB',
  green: '#2A9D63',
  greenDark: '#1E7448',
  greenSoft: '#D5EFE2',
  yellow: '#E6A817',
  yellowDark: '#B5810A',
  yellowSoft: '#FBF0D1',
  blue: '#2D6CDF',
  blueDark: '#1E4FA8',
  blueSoft: '#D8E5FA',
  white: '#FFFFFF',
  boardFrame: '#C9AD7F',
  boardFrameLight: '#E5CFA6',
  boardFrameDark: '#8F7146',
  tileStroke: '#DDD0B5',
  tileBevel: '#F5EDE0',
  safeTileTint: '#F6ECD4',
  safeStar: '#C49A42',
  crownGold: '#F5C542',
  crownGoldDark: '#BA8512',
  sixFlare: '#F5B82E',
  pawnGloss: 'rgba(255, 255, 255, 0.58)',
  pawnRim: '#FFFFFF',
  legalGlow: '#1F1810',
  captureBurst: '#FF6B1A',
  cutTarget: '#E53935',
  hudSurface: '#F8F1E3',
  shadowSoft: 'rgba(42, 33, 24, 0.24)',
} as const;

export const playerPalette = {
  red: { fill: colors.red, dark: colors.redDark, soft: colors.redSoft },
  green: { fill: colors.green, dark: colors.greenDark, soft: colors.greenSoft },
  yellow: { fill: colors.yellow, dark: colors.yellowDark, soft: colors.yellowSoft },
  blue: { fill: colors.blue, dark: colors.blueDark, soft: colors.blueSoft },
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
} as const;

export const radii = {
  sm: 8,
  md: 16,
  lg: 24,
  pill: 999,
} as const;

export const shadows = {
  board: {
    shadowColor: colors.boardShadow,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.18,
    shadowRadius: 20,
    elevation: 10,
  },
  die: {
    shadowColor: colors.boardShadow,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 10,
    elevation: 6,
  },
} as const;
