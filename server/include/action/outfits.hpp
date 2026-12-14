#pragma once

/*
  PHONE BOOTH and MANNEQUIN - blocks that keep an outfit (wiki "Phone Booth",
  "Mannequin").

  Phone Booth (Superhero Pack): "Hop inside with a punch to swap your entire
  outfit with the outfit stored inside. Presto-Change-o! You can use your
  Wrench to empty it out as well." Punched while standing in it, the worn
  clothes go in and the stored ones come out, worn. Since the Superhero Pack
  update "Phone Booths are now only usable by the lock's actual owner".
  Tile data (extra 0x13): 9 x u16, the stored outfit (hair..charm).

  Mannequin (Shop Pack): "Dress up your mannequin with clothes! Use your
  wrench to change the sign on it." Anyone with access dresses it from their
  backpack and edits its text. Tile data (extra 0x0e): string text | u8 | u32
  | 9 x u16 clothes.
*/

/** A punch or wrench on a Phone Booth or Mannequin (true = handled). */
extern bool outfit_tile(ENetEvent &event, ::world &world, const ::gamePacket &packet);

/** The windows ("phone_booth", "mannequin"). */
extern void phone_booth_return(ENetEvent &event, const ::hPipe &hPipe);
extern void mannequin_return(ENetEvent &event, const ::hPipe &hPipe);

/** Tile data for the client. */
extern void write_phone_booth(::blob &blob, const ::world &world, int index);
extern void write_mannequin(::blob &blob, const ::world &world, int index);

/** Placed / broken: an empty one. */
extern void outfit_cleared(const ::world &world, int index);
