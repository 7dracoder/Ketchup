// Play styles for the tennis bots. Each is a fixed habit the rival should learn and punish.
//   shot:  '1' topspin, '2' slice, '3' dropshot, or 'mix'
//   aim:   -1 (far left) .. 1 (far right), or 'mix'  (the mouse's x sets the aim)
//   lead:  seconds before the ball reaches the player that the bot swings
export const PERSONAS = {
  slicer: {
    about: 'Slices everything cross-court to the left, on time.',
    shot: '2', aim: -0.7, lead: 0.16,
  },
  baseliner: {
    about: 'Heavy topspin down the middle, every ball.',
    shot: '1', aim: 0, lead: 0.15,
  },
  dropper: {
    about: 'Loves the dropshot, swings early, aims right.',
    shot: '3', aim: 0.6, lead: 0.28,
  },
  random: {
    about: 'No habit at all. The control: the rival should find little to exploit.',
    shot: 'mix', aim: 'mix', lead: 'mix',
  },
};
