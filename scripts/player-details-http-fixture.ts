import type mysql from "mysql2/promise";
import type { PrismaClient } from "@prisma/client";

export async function playerFixture(sql: mysql.Connection, prisma: PrismaClient) {
  const player = await prisma.user.findUniqueOrThrow({ where: { growIdKey: "httpplayer" } });
  await sql.query("CREATE TABLE peer(uid INT PRIMARY KEY,growid VARCHAR(18),site_user_id VARCHAR(64),password VARCHAR(128),role INT DEFAULT 0,gems INT DEFAULT 0,level INT DEFAULT 1,xp INT DEFAULT 0,inventory BLOB,my_worlds BLOB,recent_worlds BLOB,online INT DEFAULT 0,current_world VARCHAR(64),last_seen BIGINT DEFAULT 0,banned_until BIGINT DEFAULT 0,muted_until BIGINT DEFAULT 0,ban_reason VARCHAR(191),titles INT DEFAULT 0)");
  await sql.query("CREATE TABLE world(name VARCHAR(64) PRIMARY KEY,owner INT,is_public INT)");
  await sql.query("CREATE TABLE friends(uid INT,friend_uid INT)");
  await sql.query("CREATE TABLE guilds(id INT PRIMARY KEY,name VARCHAR(30),statement VARCHAR(255),home_world VARCHAR(64))");
  await sql.query("CREATE TABLE guild_members(guild_id INT,uid INT,`rank` INT)");
  await sql.query("CREATE TABLE server_status(id INT PRIMARY KEY,running INT,beat_at BIGINT)");
  await sql.query("CREATE TABLE game_public_chat(id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,uid INT,world VARCHAR(64),kind VARCHAR(12),body VARBINARY(512),occurred_at BIGINT,INDEX(uid,id))");
  await sql.query("CREATE TABLE game_public_chat_status(id INT PRIMARY KEY,enabled_at BIGINT,last_flush_at BIGINT,dropped BIGINT)");
  const inv = Buffer.alloc(14); inv.writeInt32LE(40); inv.writeInt16LE(2, 4);
  inv.writeInt16LE(2, 6); inv.writeInt16LE(37, 8); inv.writeInt16LE(242, 10); inv.writeInt16LE(6, 12);
  await sql.query("INSERT INTO peer(uid,growid,site_user_id,password,gems,level,xp,inventory,my_worlds,recent_worlds,online,current_world,last_seen) VALUES(401,'HttpPlayer',?,'GAME_PASSWORD_CANARY',12345,23,789,?,'STALE_OWNERSHIP_CANARY','EARLIER\nLATEST',1,'LIVEWORLD',UNIX_TIMESTAMP())", [player.id, inv]);
  await sql.query("INSERT INTO peer(uid,growid,inventory) VALUES(402,'HttpFriend',?),(403,'HttpMember',?)", [inv, inv]);
  await sql.query("INSERT INTO world VALUES('AUTHORITATIVEWORLD',401,0),('NOT_OWNED_CANARY',402,0)");
  await sql.query("INSERT INTO friends VALUES(401,402)");
  await sql.query("INSERT INTO guilds VALUES(5,'Fixture Guild','Fixture statement','GUILDHOME')");
  await sql.query("INSERT INTO guild_members VALUES(5,401,3),(5,403,0)");
  await sql.query("INSERT INTO server_status VALUES(1,1,UNIX_TIMESTAMP())");
  await sql.query("INSERT INTO game_public_chat_status VALUES(1,UNIX_TIMESTAMP(),UNIX_TIMESTAMP(),0)");
  await prisma.item.createMany({ data: [{ slug: "fixture-dirt", name: "Fixture Dirt", category: "BLOCK", itemId: 2 }, { slug: "fixture-lock", name: "Fixture World Lock", category: "LOCK", itemId: 242 }] });
  await prisma.user.update({ where: { id: player.id }, data: { password: "SITE_PASSWORD_CANARY", cryptoAddress: "WALLET_SECRET_CANARY" } });
  await prisma.emailOtp.create({ data: { userId: player.id, codeHash: "OTP_SECRET_CANARY", purpose: "LOGIN", email: "fixture@example.invalid", expiresAt: new Date(Date.now() + 60000) } });
  await prisma.activityLog.create({ data: { userId: player.id, kind: "ACCOUNT", message: "FIXTURE_ACCOUNT_EVENT" } });
  for (let i = 0; i < 52; i++) await sql.query("INSERT INTO game_public_chat(uid,world,kind,body,occurred_at) VALUES(401,'CHATWORLD','WORLD',?,UNIX_TIMESTAMP())", [`PUBLIC_LINE_${String(i).padStart(3, "0")}${i === 51 ? " <img src=x onerror=alert(1)>" : ""}`]);
  await sql.query("INSERT INTO game_public_chat(uid,world,kind,body,occurred_at) VALUES(401,'OLD','WORLD','EXPIRED_MESSAGE_CANARY',UNIX_TIMESTAMP()-8*86400),(402,'OTHER','WORLD','OTHER_PLAYER_CHAT_CANARY',UNIX_TIMESTAMP())");
}

type Response = { status: number; body: string; location: string };
export async function checkPlayerDetails(sql: mysql.Connection, request: (role: string, page: string) => Promise<Response>, check: (label: string, condition: unknown) => void) {
  const route = "/panel/admin/players/HttpPlayer";
  await sql.query("UPDATE server_status SET beat_at=UNIX_TIMESTAMP()");
  await sql.query("UPDATE game_public_chat_status SET last_flush_at=UNIX_TIMESTAMP()");
  const founder = await request("DEVELOPER", route), body = founder.body;
  check("founder opens player details with game balances", founder.status === 200 && body.includes("data-player-details") && body.includes("12,345") && body.includes("789 XP"));
  check("world ownership uses world owner rather than stale peer cache", body.includes("AUTHORITATIVEWORLD") && !body.includes("STALE_OWNERSHIP_CANARY") && !body.includes("NOT_OWNED_CANARY"));
  check("friendship, guild, members and backpack are displayed", ["HttpFriend", "Fixture Guild", "HttpMember", "Fixture Dirt", "Fixture World Lock"].every(x => body.includes(x)));
  check("recent worlds are newest first", body.indexOf("LATEST") < body.indexOf("EARLIER"));
  check("account security activity is visible", body.includes("FIXTURE_ACCOUNT_EVENT"));
  check("fresh online presence includes the current world", body.includes("LIVEWORLD"));
  check("no password, OTP or payment secret is serialized", !["GAME_PASSWORD_CANARY", "SITE_PASSWORD_CANARY", "OTP_SECRET_CANARY", "WALLET_SECRET_CANARY"].some(x => body.includes(x)));
  check("chat is escaped and scoped to this player and seven days", body.includes("&lt;img") && !body.includes("<img src=x") && !body.includes("EXPIRED_MESSAGE_CANARY") && !body.includes("OTHER_PLAYER_CHAT_CANARY"));
  check("chat page is bounded to newest 50 records", body.includes("PUBLIC_LINE_051") && body.includes("PUBLIC_LINE_002") && !body.includes("PUBLIC_LINE_001"));
  const older = await request("DEVELOPER", route + "?before=3");
  check("stable chat cursor loads older records without repeating newest", older.body.includes("PUBLIC_LINE_001") && older.body.includes("PUBLIC_LINE_000") && !older.body.includes("PUBLIC_LINE_051"));
  for (const role of ["ADMIN", "PLAYER", "GUEST"]) {
    const denied = await request(role, route + "?role=DEVELOPER&infra=true");
    check(`${role} denied player details, including direct URL and role query`, !denied.body.includes("data-player-details") && !denied.body.includes("AUTHORITATIVEWORLD") && !denied.body.includes("PUBLIC_LINE_") && (denied.status === 404 || denied.body.includes("NEXT_HTTP_ERROR_FALLBACK;404") || denied.location.includes("/login") || denied.body.includes("NEXT_REDIRECT")));
  }
  const missing = await request("DEVELOPER", "/panel/admin/players/NoSuchFixture");
  check("unknown player has a real not-found response", !missing.body.includes("data-player-details") && (missing.status === 404 || missing.body.includes("NEXT_HTTP_ERROR_FALLBACK;404")));
  const siteOnly = await request("DEVELOPER", "/panel/admin/players/HttpModerator");
  check("site-only account does not display invented game data", siteOnly.body.includes("no linked game record") && !siteOnly.body.includes("No friends."));
  await sql.query("UPDATE server_status SET beat_at=1");
  const stale = await request("DEVELOPER", route);
  check("stale server heartbeat does not report current presence", stale.body.includes("Presence unavailable") && !stale.body.includes("LIVEWORLD"));
  await sql.query("UPDATE server_status SET beat_at=UNIX_TIMESTAMP()");
  await sql.query("RENAME TABLE friends TO friends_unavailable");
  const unavailable = await request("DEVELOPER", route);
  check("unavailable social data is distinguished from an empty friends list", unavailable.body.includes("This data could not be read") && !unavailable.body.includes("No friends."));
  await sql.query("RENAME TABLE friends_unavailable TO friends");
  await sql.query("UPDATE peer SET inventory=X'0000' WHERE uid=401");
  check("corrupt inventory is not presented as an empty backpack", (await request("DEVELOPER", route)).body.includes("This data could not be read"));
  await sql.query("UPDATE peer SET site_user_id='deleted-account' WHERE uid=401");
  check("reused GrowID cannot attach another site account's game record", (await request("DEVELOPER", route)).body.includes("no linked game record"));
}
