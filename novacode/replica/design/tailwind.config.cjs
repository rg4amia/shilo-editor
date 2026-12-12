const tokens = require('./tokens.json');

module.exports = {
  content: [],
  theme: {
    extend: {
      colors: tokens.tailwind.colors,
      borderRadius: tokens.tailwind.radius,
      fontFamily: {
        sans: [tokens.typography.familySans, 'system-ui', 'sans-serif'],
        mono: [tokens.typography.familyMono, 'ui-monospace', 'monospace'],
      },
      spacing: {
        0: `${tokens.spacing['0']}px`,
        1: `${tokens.spacing['1']}px`,
        2: `${tokens.spacing['2']}px`,
        3: `${tokens.spacing['3']}px`,
        4: `${tokens.spacing['4']}px`,
        5: `${tokens.spacing['5']}px`,
        6: `${tokens.spacing['6']}px`,
        8: `${tokens.spacing['8']}px`,
        10: `${tokens.spacing['10']}px`,
        12: `${tokens.spacing['12']}px`,
      },
      boxShadow: {
        sm: tokens.shadow.sm,
        md: tokens.shadow.md,
        ring: tokens.shadow.ring,
      },
      transitionDuration: {
        appear: tokens.motion.appear,
      },
      screens: {
        sidebar: `${tokens.layout.sidebarWidth}px`,
        content: `${tokens.layout.maxContentWidth}px`,
      },
    },
  },
  plugins: [],
};
