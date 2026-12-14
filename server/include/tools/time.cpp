#include "pch.hpp"

#include <ctime>
#include "time.hpp"

/*
  Wall clock (unix seconds).

  Tree and provider times are written to the database with this value. A
  monotonic clock (time elapsed since startup) used to be used: after the
  server or the machine restarted, the stored time stayed "in the future", the
  difference went negative and overflowed, and all trees instantly looked
  grown.
*/
u_int ticks()
{
    return (u_int)std::time(nullptr);
}
