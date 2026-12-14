#pragma once

inline bool public_interaction_item(const ::item &item) noexcept
{
    // Keep the named interaction items configurable even if an items.dat
    // revision changes their broad category (jammer family + roulette).
    switch (item.id)
    {
        case 226:  // Signal Jammer
        case 1276: // Punch Jammer
        case 1278: // Zombie Jammer
        case 756:  // Slot Machine
        case 758:  // Roulette Wheel
        case 3768: // Steam Crank: "Use your wrench to decide whether to allow the public to adjust it"
            return true;
        default:
            break;
    }
    return item.type == type::SFX_BLOCK || item.type == type::RANDOM ||
           item.type == type::TOGGLEABLE_BLOCK || item.type == type::TOGGLEABLE_ANIMATED_BLOCK;
}

inline bool can_configure_interaction(::world &world, const ::peer &p, int x, int y)
{
    if (p.role >= MODERATOR || world.owner == p.user_id) return true;
    if (const auto *lock = area_lock_at(world, x, y))
        return lock->owner == p.user_id || std::ranges::find(lock->access, p.user_id) != lock->access.end();
    return !world.owner || std::ranges::find(world.access, p.user_id) != world.access.end();
}

inline void interaction_edit(ENetEvent &event, const ::hPipe &fields)
{
    auto *p = static_cast<::peer*>(event.peer->data);
    auto w = std::ranges::find(worlds, p->recent_worlds.back(), &::world::name);
    const int x = atoi(fields["tilex"].c_str()), y = atoi(fields["tiley"].c_str());
    if (w == worlds.end() || !in_world(x, y) || fields["buttonClicked"] == "Cancel") return;
    auto &block = w->blocks[cord(x, y)];
    if (!public_interaction_item(id_to_item(block.fg)) || !can_configure_interaction(*w, *p, x, y)) return;
    const u_char before = block.state[2];
    block.state[2] = fields["checkbox_public"] == "1" ? before | S_PUBLIC : before & ~S_PUBLIC;
    db_transaction tx;
    if (tx) w->save();
    if (!tx || !tx.commit()) { block.state[2] = before; return; }
    send_tile_update(event, ::gamePacket{.id = block.fg, .punch = {x, y}}, block, *w);
}
