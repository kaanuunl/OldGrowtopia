import type { Class } from "../../types/tf";
import { ActionTypes, TankTypes } from "../../const/index";
import { DoorTile } from "./DoorTile";
import { NormalTile } from "./NormalTile";
import { SignTile } from "./SignTile";
import { Tile } from "../Tile";
import type { World } from "../../core/World";
import type { TileData } from "../../types/index";
import { LockTile } from "./LockTile";
import type { Base } from "../../core/Base";
import { HeartMonitorTile } from "./HeartMonitorTile";
import { DisplayBlockTile } from "./DisplayBlockTile";
import { SwitcheROO } from "./SwitcheROO";
import { WeatherTile } from "./WeatherTile";
import { DiceTile } from "./DiceTile";
import { SeedTile } from "./SeedTile";
import { ExtendBuffer } from "../../utils/index";
import { TankPacket } from "growtopia.js";
import logger from "../../logger";

const TileMap: Record<number, Class<Tile>> = {
  [ActionTypes.DOOR]:            DoorTile,
  [ActionTypes.MAIN_DOOR]:       DoorTile,
  [ActionTypes.PORTAL]:          DoorTile,
  [ActionTypes.SIGN]:            SignTile,
  [ActionTypes.LOCK]:            LockTile,
  [ActionTypes.HEART_MONITOR]:   HeartMonitorTile,
  [ActionTypes.DISPLAY_BLOCK]:   DisplayBlockTile,
  [ActionTypes.SWITCHEROO]:      SwitcheROO,
  [ActionTypes.WEATHER_MACHINE]: WeatherTile,
  [ActionTypes.DICE]:            DiceTile,
  [ActionTypes.BACKGROUND]:      NormalTile,
  [ActionTypes.FOREGROUND]:      NormalTile,
  [ActionTypes.SEED]:            SeedTile,
};

// constructs a new Tile subclass based on the ActionType.
// if itemType is not specified, it will get the item type from data.fg.
//  otherwise, it will use the provided itemType. (Only usesd to bootstrap itemType)
const tileFrom = (
  base: Base,
  world: World,
  data: TileData,
  itemType?: ActionTypes,
) => {
  /*
   * Reading the item type is INSIDE the try too.
   *
   * This line used to be outside and was forced with two `!`; for a `fg`
   * value with no counterpart in items.dat (or when `data` never arrived)
   * it threw a TypeError directly. One of the callers is the disconnect
   * handler - while refreshing the heart monitor tiles in
   * `events/Disconnect.ts` - and that runs synchronously from the ENet
   * service loop: a single bad tile could stop the whole server from
   * processing packets.
   *
   * A tile we do not recognize is a tile with no known behaviour: we fall
   * back to NormalTile, as is already done below.
   */
  try {
    const type = itemType ?? base.items.metadata.items.get(Number(data.fg))?.type;
    if (type === undefined) return new NormalTile(base, world, data);

    const Tile = TileMap[type];
    if (!Tile) return new NormalTile(base, world, data);

    return new Tile(base, world, data);
  } catch (e) {
    logger.debug(e);

    return new NormalTile(base, world, data);
  }
};

//TOOD: Move this to appropriate place.
async function tileUpdateMultiple(world: World, tiles: Tile[]): Promise<void> {
  const finalBuffer = new ExtendBuffer(0);

  for (const tile of tiles) {
    const tileBuffer = await tile.parse();

    finalBuffer.grow(tileBuffer.data.byteLength + 8);
    finalBuffer.writeU32(tile.data.x);
    finalBuffer.writeU32(tile.data.y);

    tileBuffer.data.copy(finalBuffer.data, finalBuffer.mempos);

    finalBuffer.mempos += tileBuffer.data.byteLength;
  }

  finalBuffer.grow(4);
  finalBuffer.writeU32(0xffffffff);

  world.every((p) =>
    p.send(
      new TankPacket({
        type: TankTypes.SEND_TILE_UPDATE_DATA_MULTIPLE,
        data: () => finalBuffer.data,
      }),
    ),
  );
}

// const tileParse = async (
//   actionType: number,
//   base: Base,
//   world: World,
//   block: TileData
// ) => {
//   try {
//     let Class = TileMap[actionType];

//     if (!Class) Class = NormalTile;

//     const tile = new Class(base, world, block);
//     await tile.init();
//     const val = await tile.parse();
//     return val;
//   } catch (e) {
//     consola.warn(e);

//     const Class = NormalTile;

//     const tile = new Class(base, world, block);
//     await tile.init();
//     const val = await tile.parse();
//     return val;
//   }
// };

export { TileMap, tileFrom, tileUpdateMultiple /*, tileParse*/ };
