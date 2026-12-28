export const colors = {
  tabletop: '#EFE4CE',
  tabletopEdge: '#D8C5A0',
  boardSurface: '#FFFBF2',
  boardShadow: '#6A4E23',
  ink: '#2A2118',
  inkMuted: '#6B5B4B',
  red: '#D64045',
  redDark: '#A82A2E',
  green: '#2A9D63',
  greenDark: '#1E7448',
  yellow: '#E6A817',
  yellowDark: '#B5810A',
  blue: '#2D6CDF',
  blueDark: '#1E4FA8',
  white: '#FFFFFF',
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
