#include "pch.hpp"
#include "morph.hpp"

namespace
{
    constexpr short MORPH_ITEMS[] = {
        4288,  // Present Goblin Home Edition
        5480, 5482, 5484, 5486, 5488, // Rayman's Fist, Hair, Hoodie, Shoes, Nose
        7206,  // The Great Chameleon: Master of Disguise
        7384,  // Go-Go-Growformer!
        7584,  // Sprite's Robe
        9136, 9138, // Dueling Star Fighter - Rebel Raider, Imperial Enforcer
        9172, 9174, 9176, 9178, 9180, // Armored WinterBot - Back, Feet, Fists, Mail, Greaves
        10412, // Diamond Dust
        10426, // Mystic Snow Fox
        10952, 10954, 10956, 10958, 10960, // Space Badger, Mouse, Dog, Pig, Rabbit
        11506, 11508, // Mask of The Dragon, Royal Mask of The Dragon
        11554, 11556, 11558, 11560, // Bodvar, Val, Sam Fisher, Ezio
        12014, 12016, 12018, 12020, // Dal's Phasers, Gwyn's Heirloom, Rok's Fists, Jankom Pog's Multi-Mitt
        12646, 12648, 12650, // Altair, Eivor, Bayek
        12866, 12868, // Street Dog, Street Rabbit
        12872, 12874, // Red Panda Spirit, Royal Red Panda Spirit
        13196, // Rabbid Buddy
        13220, // Aurora and Igniculus
        13892, 13894, 13896, // Basim, Connor, Kassandra
        14068, 14070, // Beastformer!, Royal Beastformer!
        14710, // Misthios' Hugo
        15284, // Nix
        15286, // SWAT Truck
        15288, // Edward
        15290, // Yasuke
        15596, // uzxi's Cultist Locket
        15694, // Bone Bike
        15840, 15842, // Maverick Armor, Royal Maverick Armor
        15992, // Space Cat
        16040, // Grand Minimus Magic
        16048, // Orion
    };

    bool has_on(const ::peer &p, short id) { return std::ranges::any_of(p.clothing, [id](float c) { return (short)c == id; }); }

    std::vector<short> worn_morphs(const ::peer &p)
    {
        std::vector<short> out{};
        for (float cloth : p.clothing)
            if (cloth > 0 && morph_item((int)cloth)) out.push_back((short)cloth);
        return out;
    }

    /* Everyone in the world sees the new form (or the wearable one again) */
    void broadcast(ENetPeer &peer)
    {
        const ::peer *p = static_cast<::peer*>(peer.data);
        if (p->netid == 0 || p->recent_worlds.back().empty()) return;
        peers(p->recent_worlds.back(), PEER_SAME_WORLD, [&](ENetPeer &target) {
            const ::peer *viewer = static_cast<::peer*>(target.data);
            if (!viewer || hidden_from(*p, *viewer)) return;
            if (p->morph == 0) send_varlist(&target, { "OnClearItemTransforms" }, p->netid);
            else send_morph(target, *p);
        });
    }
}

bool morph_item(int id) noexcept
{
    return std::ranges::find(MORPH_ITEMS, (short)id) != std::end(MORPH_ITEMS);
}

std::string morph_buttons(const ::peer &p)
{
    const std::vector<short> worn = worn_morphs(p);
    std::string out{};
    for (short id : worn)
        out += std::format("add_button|transform_{}|`w{}{}``|noflags|0|0|\n", id, p.morph == id ? "Untransform" : "Transform",
            worn.size() > 1 ? std::format(" ({})", id_to_item(id).raw_name) : std::string{});
    return out;
}

bool morph_button(ENetEvent &event, const std::string &clicked)
{
    if (!clicked.starts_with("transform_")) return false;
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    const int id = atoi(clicked.c_str() + 10);
    if (!morph_item(id) || !has_on(*pPeer, (short)id)) return true; // @note took it off while the menu was open
    pPeer->morph = pPeer->morph == id ? 0 : (short)id;
    broadcast(*event.peer);
    return true;
}

void send_morph(ENetPeer &target, const ::peer &p)
{
    if (p.netid == 0 || p.morph == 0 || !has_on(p, p.morph)) return;
    send_varlist(&target, { "OnSetItemTransform", (int)p.morph }, p.netid);
}

bool morph_taken_off(::peer &p)
{
    if (p.morph == 0 || has_on(p, p.morph)) return false;
    p.morph = 0;
    return true;
}
