#pragma once

/*
  GROWSHOW TV and the ADVERTISERS PACK (wiki "GrowShow TV", "Ad Control
  Block", "Ad Block 2x3").

  GrowShow TV: "Growtopia's most loved gameshow now brings you its very own TV
  to watch up to 5 ads per day for AMAZING prizes." Wrenched, it offers an ad;
  each one watched gives a Locked and Loaded Gatcha or a Surgery Gatcha, five
  a day. OldGrowtopia plays no third-party ads, so a "video" is the prize
  straight away.

  Ad Control Block: "check and collect your gem earnings and turn off
  background ad elements. YOU may only use 1 of these per world" - a second
  one: "Air Traffic Safety Regulations prohibit more than one Ad Control Block
  in a world." The owner's window shows the world's ad gem earnings. There are
  no third-party ads here (the sky never shows ad boards - commands/weather.hpp
  NO_AD_SKY), so the earnings stay at 0 and the background ads are always off.
*/

/** A wrench on a GrowShow TV or an Ad Control Block, or placing a second Ad Control Block (true = handled). */
extern bool ads_tile(ENetEvent &event, ::world &world, const ::gamePacket &packet);

/** The windows ("growshow_tv", "ad_control"). */
extern void growshow_return(ENetEvent &event, const ::hPipe &hPipe);
extern void ad_control_return(ENetEvent &event, const ::hPipe &hPipe);
