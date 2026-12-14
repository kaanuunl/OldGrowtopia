#pragma once

extern void receive(ENetEvent& event);

/**
 * The kind of the packet being handled right now: the action name of a text
 * packet ("action|input") or "game 0xNN" - never its content. The main loop
 * names it when a handler is slow.
 */
extern std::string last_packet_kind;

/**
 * The shape of a text packet for the chat diagnostic: its type, size, NUL
 * terminator, line endings, and every field as a protocol word or a [length].
 * Values are never printed, so chat and tokens stay out of the log.
 */
extern std::string text_packet_shape(std::span<const enet_uint8> data);
