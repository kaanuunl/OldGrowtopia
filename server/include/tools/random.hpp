#pragma once

/** A random integer in [param_1, param_2): the top value is left out (RandomRange(0, n) indexes n things). */
extern int RandomRange(int param_1,int param_2);

/** A random integer in [lo, hi], both ends included (a coin flip is RandomBetween(0, 1)). */
inline int RandomBetween(int lo, int hi) { return RandomRange(lo, hi + 1); }

extern float RandomRangeFloat(float param_1,float param_2);
