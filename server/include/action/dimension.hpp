#pragma once

/*
  DIMENSION BLOCK (6156): "Now you see them, now you don't! These blocks like
  to phase in and out of our visual dimension, but don't worry - they're still
  there!" Placed, it is invisible, "slightly flickering every five seconds"
  (wiki), and solid all the time.

  The 5.61 client draws a Dimension Block only while its tile's "on" flag
  (0x40, our S_TOGGLE) is set (fn 0x100c0c51f), and nothing in the client sets
  that flag: the server flickers them - every five seconds the flag goes on
  for a moment and off again, for everyone in the world.
*/

/** Call often: flickers the Dimension Blocks of the worlds with players in them. */
extern void dimension_tick();
