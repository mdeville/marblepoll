// One colour pair per option, in option order: [base, swirl]. The base is the team colour everywhere; the swirl
// is the stripe painted on that team's marbles.
export const PALETTE = [['#c8452f', '#f4c9a8'], ['#1f6f8b', '#bfe3ea'], ['#e0a526', '#fff1c2'], ['#3d8a55', '#cdeccf'],
                        ['#6b4aa0', '#dccdf2'], ['#d9638a', '#fbd6e2'], ['#2b3a55', '#aebbd6'], ['#e8e4da', '#c8452f']];
export const TEAM_COLORS = PALETTE.map(([base]) => base);
