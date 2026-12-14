import { TextPacket, Variant } from "growtopia.js";
import bcrypt from "bcryptjs";
import { Base } from "../core/Base";
import { Peer } from "../core/Peer";
import { parseAction, formatToDisplayName } from "../utils/index";
import { PacketTypes } from "../const/index";
import { verifyLoginToken, clientInfo } from "../token";
import type { PlayerRow } from "../db/Player";
import logger from "../logger";

/**
 * Login packet (type 2).
 *
 * There are two login paths:
 *
 *   1. `ltoken` - the path of the real client. The player first goes
 *      through the login screen on the site (`/player/growid/login/validate`),
 *      the site hands out a signed token and the client sends it on the
 *      ENet connection. The token CARRIES NO PASSWORD; its security comes
 *      from the signature.
 *
 *   2. `tankIDName` + `tankIDPass` - old clients and local test scripts.
 *      The password is verified with bcrypt.
 *
 * On the first path GrowServer's original version redirects the player to
 * another server (`OnSendToServer`), because there the login server and
 * the game server are separate processes. Here there is a single process:
 * the player is let in as soon as the token is verified - an extra redirect
 * would force the client to connect once more and slow down the login.
 */
export class ITextPacket {
  public obj: Record<string, string | number>;

  constructor(
    public base: Base,
    public peer: Peer,
    public chunk: Buffer,
  ) {
    this.obj = parseAction(chunk);
  }

  public async execute() {
    if (this.obj.action) return;

    logger.debug("Text packet:", this.obj);

    if (this.checkVersion()) return;

    if (this.obj.ltoken) {
      this.logClient(String(this.obj.ltoken));
      await this.loginWithToken(String(this.obj.ltoken));
      return;
    }

    if (this.obj.tankIDName && this.obj.tankIDPass) {
      await this.loginWithPassword(
        String(this.obj.tankIDName),
        String(this.obj.tankIDPass),
      );
    }
  }

  /**
   * Writes the fields the client reports about itself to the log.
   *
   * NOT used for authorization - it comes from the unsigned part of the
   * token. Which version, which platform, which country is connecting: the
   * only concrete way to debug missing texture and version problems.
   */
  private logClient(ltoken: string) {
    const info = clientInfo(ltoken);
    if (!Object.keys(info).length) return;

    this.peer.data.platformID = info.platformID;
    logger.info(
      `client: v${info.game_version ?? "?"} platform=${info.platformID ?? "?"} country=${info.country ?? "?"}`,
    );
  }

  /**
   * Is the client version the one we expect?
   *
   * Taken from GrowServer v3.2.0. A client on the wrong version used to get
   * stuck in an unintelligible way after connecting; now it says what
   * happened and gives a download link.
   *
   * OFF BY DEFAULT: as long as `GAME_CLIENT_VERSION` is empty no version is
   * rejected. Since we have no client of our own, pinning a version would
   * lock everyone out on every Growtopia update - turning it on must be a
   * deliberate decision.
   *
   * @returns `true` if the login was stopped.
   */
  private checkVersion(): boolean {
    const expected = this.base.config.server.clientVersion;
    if (!expected || this.base.config.server.bypassVersionCheck) return false;

    const actual = String(this.obj.game_version ?? "");
    if (!actual || actual === expected) return false;

    logger.warn(`Version mismatch: client ${actual}, expected ${expected}`);

    this.peer.send(
      TextPacket.from(
        PacketTypes.ACTION,
        "action|log",
        `msg|\`4UPDATE REQUIRED!\`\` : The \`$V${expected}\`\` update is now available for your device. You'll need to install it before you can play online.`,
      ),
      TextPacket.from(
        PacketTypes.ACTION,
        "action|set_url",
        "url|https://growtopiagame.com/",
        "label|Download Latest Version",
      ),
    );
    this.peer.disconnect();
    return true;
  }

  /** Login failed - tell the client why and drop the connection. */
  private reject(message: string) {
    this.peer.send(Variant.from("OnConsoleMessage", message));
    this.peer.send(
      TextPacket.from(
        PacketTypes.ACTION,
        "action|set_url",
        `url|${this.base.config.web.loginScheme}://${this.base.config.web.loginHost}/login`,
        "label|`$Recover your account``",
      ),
    );
    this.peer.disconnect();
  }

  /**
   * Login-accept packet.
   *
   * The third and fourth fields announce the asset CDN. IF THEY ARE WRONG the
   * game looks "running" but the client cannot download any texture and draws
   * the Growtopia logo in place of every block; the inventory squares stay
   * empty. This was the real cause of what was long mistaken for a server
   * bug - the `0000/0000` path returned 401 on Akamai.
   */
  private sendSuperMain() {
    this.peer.send(
      Variant.from(
        "OnSuperMainStartAcceptLogonHrdxs47254722215a",
        parseInt(this.base.items.hash),
        this.base.config.web.cdnHost,
        this.base.config.web.cdnPath,
        "cc.cz.madkite.freedom org.aqua.gg idv.aqua.bulldog com.cih.gamecih2 com.cih.gamecih com.cih.game_cih cn.maocai.gamekiller com.gmd.speedtime org.dax.attack com.x0.strai.frep com.x0.strai.free org.cheatengine.cegui org.sbtools.gamehack com.skgames.traffikrider org.sbtoods.gamehaca com.skype.ralder org.cheatengine.cegui.xx.multi1458919170111 com.prohiro.macro me.autotouch.autotouch com.cygery.repetitouch.free com.cygery.repetitouch.pro com.proziro.zacro com.slash.gamebuster",
        "proto=225|choosemusic=audio/mp3/about_theme.mp3|active_holiday=0|wing_week_day=0|ubi_week_day=0|server_tick=638729041|clash_active=0|drop_lavacheck_faster=1|isPayingUser=0|usingStoreNavigation=1|enableInventoryTab=1|bigBackpack=1|",
        0,
      ),
    );
  }

  /** If the same account is open on another connection, drops that session. */
  private kickExistingSession(player: PlayerRow) {
    const existing = this.base.cache.peers.find((p) => p.userID === player.id);
    if (!existing) return;

    const other = new Peer(this.base, existing.netID);
    other.send(
      Variant.from(
        "OnConsoleMessage",
        "`4Logged in from another device.`` This session is closing.",
      ),
    );
    other.leaveWorld();
    other.disconnect();
  }

  /** Is the account banned? If the ban has expired the player is let in. */
  private banMessage(player: PlayerRow): string | null {
    if (!player.banned) return null;
    if (player.bannedUntil && player.bannedUntil <= new Date()) return null;

    const until = player.bannedUntil
      ? ` (until ${player.bannedUntil.toLocaleDateString("en-GB")})`
      : " (permanent)";
    const reason = player.banReason ? ` Reason: ${player.banReason}` : "";

    return `\`4This GrowID is suspended.\`\`${until}${reason}`;
  }

  /** Nobody can get in while maintenance mode is on. */
  private maintenanceMessage(): string | null {
    const maint = this.base.config.web.maintenance;
    return maint.enable ? `\`4Maintenance:\`\` ${maint.message}` : null;
  }

  private async loginWithToken(ltoken: string) {
    const payload = verifyLoginToken(ltoken, this.base.config.server.authSecret);

    if (!payload) {
      logger.warn("Invalid or expired login token");
      return this.reject(
        "`4Could not verify your login.`` Please log in again from the website.",
      );
    }

    const player = await this.base.database.players.getByCuid(payload.userId);
    if (!player) {
      logger.warn(`Account in token not found: ${payload.growId}`);
      return this.reject("`4Account not found.``");
    }

    // Is the GrowID in the token the same as the one in the database? If not,
    // the token was generated for another account.
    if (player.name !== payload.growId.toLowerCase()) {
      logger.warn(`Token/account mismatch: ${payload.growId} != ${player.name}`);
      return this.reject("`4Could not verify your login.``");
    }

    await this.acceptLogin(player);
  }

  private async loginWithPassword(growId: string, password: string) {
    const player = await this.base.database.players.get(growId);

    if (!player || !(await bcrypt.compare(password, player.password))) {
      logger.warn(`Wrong GrowID/password: ${growId}`);
      return this.reject("`4Wrong GrowID or password.``");
    }

    await this.acceptLogin(player);
  }

  /** Lets the verified player into the game. */
  private async acceptLogin(player: PlayerRow) {
    const blocked = this.maintenanceMessage() ?? this.banMessage(player);
    if (blocked) return this.reject(blocked);

    this.kickExistingSession(player);
    this.sendSuperMain();
    this.peer.send(Variant.from("SetHasGrowID", 1, player.display_name, ""));

    const inventory = JSON.parse(player.inventory);
    const clothing = JSON.parse(player.clothing);

    this.peer.data.name = player.name;
    this.peer.data.displayName = player.display_name;
    this.peer.data.rotatedLeft = false;
    this.peer.data.country = String(this.obj.country ?? "us");
    this.peer.data.userID = player.id;
    this.peer.data.role = player.role;
    this.peer.data.inventory = inventory;
    this.peer.data.clothing = clothing;
    this.peer.data.gems = player.gems;
    this.peer.data.world = "EXIT";
    this.peer.data.level = player.level;
    this.peer.data.exp = player.exp;
    this.peer.data.lastVisitedWorlds = JSON.parse(player.last_visited_worlds);
    this.peer.data.heartMonitors = new Map<string, number[]>(
      Object.entries(JSON.parse(player.heart_monitors) as Record<string, number[]>),
    );

    this.peer.data.state = {
      mod: 0,
      canWalkInBlocks: false,
      modsEffect: 0,
      isGhost: false,
      lava: { damage: 0, resetStateAt: 0 },
    };

    // The display name is built together with the role colour; since
    // `player.name` is a lower-cased key, the real spelling (`display_name`)
    // is used, not that.
    await this.peer.updateDisplayName(
      formatToDisplayName(player.display_name, player.role),
    );
    this.peer.setGems(this.peer.data.gems);

    await this.peer.saveToCache();
    await this.peer.saveToDatabase();
    await this.base.database.players.setOnline(player.id, true);

    logger.info(
      `login: ${player.display_name} (netID ${this.peer.data.netID}, game id ${player.id})`,
    );
  }
}
