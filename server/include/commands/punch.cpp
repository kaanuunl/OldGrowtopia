#include "pch.hpp"
#include "onVariant/SetClothing.hpp"
#include "onVariant/ConsoleMessage.hpp"

#include "database/punch_effects.hpp"
#include "punch.hpp"

u_char get_punch_id(u_int item_id)
{
    const auto found = std::ranges::lower_bound(PUNCH_EFFECT_ITEMS, item_id, {}, [](const punch_effect_item &e) { return (u_int)e.id; });
    return (found != std::end(PUNCH_EFFECT_ITEMS) && (u_int)found->id == item_id) ? found->effect : 0;
}

void punch(ENetEvent& event, const std::string_view text) 
{
    const std::string id{ text.substr(sizeof("punch ")-1) };
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    pPeer->punch_effect = (u_char)atoi(id.c_str());
    on::SetClothing(*event.peer);
}