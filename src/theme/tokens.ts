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
  boardFrameDark: '#9A7D52',
  tileStroke: '#DFD2B8',
  safeTileTint: '#F4ECDC',
  safeStar: '#B89B6A',
  crownGold: '#F0C04A',
  crownGoldDark: '#C2911F',
  pawnGloss: 'rgba(255, 255, 255, 0.55)',
  pawnRim: '#FFFFFF',
  legalGlow: '#1F1810',
  captureBurst: '#FF7B29',
  hudSurface: '#F8F1E3',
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
