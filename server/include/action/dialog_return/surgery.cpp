#include "pch.hpp"
#include "tools/random.hpp"
#include "tools/security.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "action/consumables.hpp"
#include "action/maladies.hpp"
#include "achievements.hpp"
#include "legendary.hpp"
#include "vending.hpp" // @note inventory_room()

#include "surgery.hpp"

namespace
{
    constexpr short SPONGE = 1258, SCALPEL = 1260, ANESTHETIC = 1262, ANTISEPTIC = 1264, ANTIBIOTICS = 1266, SPLINT = 1268,
                    STITCHES = 1270, LAB_KIT = 4318, CLAMP = 4314, PINS = 4308, TRANSFUSION = 4310, ULTRASOUND = 4316,
                    DEFIBRILLATOR = 4312, EMPTY_TRAY = 4320, CADUCEUS = 4298;
    constexpr short TOOLS[] = { SPONGE, SCALPEL, ANESTHETIC, ANTISEPTIC, ANTIBIOTICS, SPLINT, STITCHES, LAB_KIT, CLAMP, PINS, TRANSFUSION, ULTRASOUND, DEFIBRILLATOR };
    constexpr int MALPRACTICE_SECONDS = 3600;
    constexpr short HOSPITAL_BED = 1256, VACCINE_DROP = 8534;

    /* Growtopia wiki "Guide:Surgery" - Possible diagnoses */
    struct diagnosis
    {
        const char *name;
        bool flu;         // @note found by the Lab Kit; cured by bringing the temperature down
        bool fever;       // @note the temperature climbs from the start
        int bleeding, pulse, broken, shattered, cuts, dirt;
        bool fix;         // @note needs Fix It once enough incisions are made
        bool heart;       // @note the heart stops now and then once the patient is open
    };
    constexpr diagnosis DIAGNOSES[] = {
        { "Broken Arm",              false, false, 1, 4, 2, 0, 0, 0, false, false },
        { "Broken Leg",              false, false, 0, 4, 1, 1, 1, 0, false, false },
        { "Bird Flu",                true,  true,  0, 4, 0, 0, 0, 0, false, false },
        { "Turtle Flu",              true,  true,  0, 4, 0, 0, 0, 0, false, false },
        { "Monkey Flu",              true,  true,  0, 4, 0, 0, 0, 0, false, false },
        { "Nose Job",                false, false, 0, 4, 0, 0, 1, 0, true,  false },
        { "Lung Tumor",              false, false, 0, 4, 0, 0, 1, 0, true,  false },
        { "Heart Attack",            false, false, 0, 3, 0, 0, 2, 0, true,  true  },
        { "Brain Tumor",             false, false, 0, 4, 0, 0, 5, 0, true,  false },
        { "Liver Infection",         false, true,  0, 4, 0, 0, 2, 0, true,  false },
        { "Kidney Failure",          false, true,  0, 4, 0, 0, 2, 0, true,  false },
        { "Appendicitis",            false, true,  0, 4, 0, 0, 3, 1, true,  false },
        { "Swallowed a World Lock",  false, true,  0, 4, 0, 0, 2, 0, true,  false },
        { "Herniated Disc",          false, true,  0, 4, 0, 0, 3, 0, true,  false },
        { "Broken Everything",       false, true,  0, 4, 3, 2, 1, 0, true,  false },
        { "Serious Head Injury",     false, false, 1, 4, 0, 0, 1, 0, true,  false },
        { "Serious Trauma with a punctured lung", false, false, 1, 3, 2, 1, 2, 1, true, false },
        { "Massive Trauma",          false, false, 2, 2, 2, 1, 3, 0, true,  false },
        /* The maladies, in malady order (action/maladies.hpp): "Torn Punching Muscle: clean, one incision then close";
           "Gem Cuts: slight bleeding, two incisions"; "Broken Heart: high fever, two shattered bones, frequent heart stops" */
        { "Torn Punching Muscle",    false, false, 0, 4, 0, 0, 1, 0, true,  false },
        { "Gem Cuts",                false, false, 1, 4, 0, 0, 2, 0, true,  false },
        { "Chicken Feet",            false, false, 0, 4, 2, 0, 1, 0, true,  false },
        { "Grumbleteeth",            false, false, 0, 4, 0, 0, 2, 1, true,  false },
        { "Broken Heart",            false, true,  0, 4, 0, 2, 2, 0, true,  true  },
        { "Chaos Infection",         false, true,  1, 3, 0, 0, 3, 0, true,  true  },
        { "Moldy Guts",              false, true,  0, 4, 0, 0, 3, 2, true,  false },
        { "Brainworms",              false, false, 0, 4, 0, 0, 4, 0, true,  false },
        { "Lupus",                   false, true,  1, 4, 1, 0, 2, 0, true,  false },
        { "Ecto-Bones",              false, false, 0, 4, 0, 2, 2, 0, true,  false },
        { "Fatty Liver",             false, true,  0, 4, 0, 0, 3, 1, true,  false },
    };
    constexpr int BASE_DIAGNOSES = 18;          // @note the ordinary ones; the maladies follow
    static_assert(std::size(DIAGNOSES) == BASE_DIAGNOSES + (int)malady::COUNT - 1);
    constexpr int MALADY_RECOVERY_SECONDS = 3600, PLAYER_RECOVERY_SECONDS = 4 * 3600; // @note "a cured malady: Recovering for one hour instead of four"

    /* Growtopia wiki "Guide:Surgery" - Surgery Rewards (a common prize comes with a Caduceus) */
    struct prize { short id; short count; bool common; };
    constexpr prize PRIZES[] = {
        { 0, 5, true }, // @note any surgical tool x5
        { 1242, 1, true }, { 1244, 1, true }, { 1246, 1, true }, { 1248, 1, true }, { 1282, 1, true }, { 1284, 1, true }, { 1286, 1, true },
        { 1290, 10, true }, { 1292, 5, true }, { 1288, 5, true }, { 1294, 5, true }, { 1256, 1, false }, { 2586, 1, false }, { 782, 1, true },
        { 3536, 1, true }, { 764, 1, true }, { 4176, 1, true }, { 4322, 1, false }, { 2976, 1, false }, { 4080, 1, false }, { 3790, 1, false },
        { 4990, 1, false }, { 8954, 1, false }, { 1506, 1, false }, { 1274, 1, false }, { 1252, 1, false }, { 8284, 1, false }, { 2992, 1, false },
        { 3172, 1, false }, { 10092, 1, false }, { 11224, 1, false }, { 9000, 1, false }, { 10112, 1, false }, { 10094, 1, false }, { 13698, 1, false },
        { 14676, 1, false }, { 14690, 1, true }, { 14678, 1, true }, { 14672, 1, true }, { 14688, 1, true }, { 14686, 1, true }, { 12450, 1, false },
        { 14674, 1, false }, { 14682, 1, false }, { 14684, 1, false },
    };

    /* What a slipping hand does (wiki "Skill Fail") */
    const char *fail_line(short tool)
    {
        switch (tool)
        {
            case LAB_KIT: return "You contaminated the sample.";
            case ANTIBIOTICS: return "This is the wrong medication! The bacteria like it.";
            case TRANSFUSION: return "You spilled blood everywhere!";
            case ANTISEPTIC: return "You spilled antiseptic on your shoes. They are very clean now.";
            case SPONGE: return "You somehow managed to eat the sponge.";
            case STITCHES: return "You somehow tied yourself up in stitches.";
            case ANESTHETIC: return "You end up inhaling all the anesthetic yourself. You feel woozy.";
            case ULTRASOUND: return "You scanned the nurse with your ultrasound!";
            case DEFIBRILLATOR: return "You electrocuted yourself!";
            case SPLINT: return "You somehow cut the patient.";
            case PINS: return "You jabbed the pin through the artery!";
            case CLAMP: return "The clamp fell out of your hand, oh well.";
            case SCALPEL: return "This will leave a nasty scar, but you managed to cut the right place.";
            default: return "You screwed it up! Try again.";
        }
    }

    ::peer &me(ENetEvent &event) { return *static_cast<::peer*>(event.peer->data); }

    long long carried(const ::peer &p, short id)
    {
        auto it = std::ranges::find(p.slots, id, &::slot::id);
        return it == p.slots.end() ? 0 : it->count;
    }

    /* Surgeon Skill: one point a surgery, up to 100; a slip is 1 in 3 at first, 1 in 30 for a master */
    bool slips(const ::peer &p)
    {
        const long long skill = std::min<long long>(100, p.profile.stats[(std::size_t)stat::SURGERIES]);
        int chance = (int)(330 - skill * 3);
        /* Skill Spice ("half the skill fails in Surgery and Startopia"), Tea ("Calm Nerves") - they don't stack */
        if (has_mod(p, mod_kind::SPICEY_SKILLS) || has_mod(p, mod_kind::CALM_NERVES)) chance /= 2;
        if (has_mod(p, mod_kind::MALADY_BROKEN_HEART)) chance *= 2; // @note Broken Heart: "higher skill fail chance"
        return RandomRange(0, 999) < chance;
    }

    const char *pulse_text(int pulse)
    {
        return pulse >= 4 ? "`2Strong``" : pulse == 3 ? "`2Good``" : pulse == 2 ? "`6Weak``" : pulse == 1 ? "`4Very weak``" : "`4Extremely weak``";
    }

    bool needs_fix(const ::surgery_state &s) { return DIAGNOSES[s.diagnosis].fix && !s.fixed; }
    bool fix_ready(const ::surgery_state &s) { return s.diagnosed && needs_fix(s) && s.incisions >= s.cuts; }

    void show(ENetEvent &event)
    {
        ::peer &p = me(event);
        const ::surgery_state &s = p.surgery;
        const diagnosis &d = DIAGNOSES[s.diagnosis];
        std::string w = std::format(
            "set_default_color|`o\n"
            "add_label_with_icon|big|`w{}``|left|{}|\n"
            "add_spacer|small|\n"
            "{}"
            "add_smalltext|Status: {}|left|\n"
            "add_smalltext|Pulse: {}    Temp: {}{:.1f}``{}|left|\n"
            "add_smalltext|Operation site: {}    Incisions: `w{}``|left|\n",
            s.patient ? "Surgery" : s.train ? "Train-E" : "Surg-E", s.patient ? HOSPITAL_BED : s.train ? TRAIN_E : SURG_E,
            s.note.empty() ? std::string{} : std::format("add_textbox|{}|left|\n", s.note),
            s.heart >= 0 ? "`4Heart stopped!``" : s.sleep > 0 ? (s.sleep <= 2 ? "`6Coming to``" : "`3Unconscious``") : "`2Awake``",
            pulse_text(s.pulse), s.temp >= 100.4f ? "`4" : "`w", s.temp, s.fever ? " `4(rising)``" : "",
            s.dirt == 0 ? "`2Clean``" : s.dirt == 1 ? "`6Not sanitary``" : "`4Unsanitary``", s.incisions);
        if (s.bleeding) w += std::format("add_smalltext|{}|left|\n", s.bleeding >= 2 ? "`4Patient is losing blood very quickly!``" : "`4Patient is losing blood!``");
        if (s.cant_see) w += "add_smalltext|`4You can't see what you are doing!``|left|\n";
        w += std::format("add_smalltext|Diagnosis: {}|left|\n", s.diagnosed ? std::format("`w{}``", d.name) : std::string{"`8unknown - use the Ultrasound (or a Lab Kit)``"});
        if (s.diagnosed && !d.flu) w += std::format("add_smalltext|Broken bones: `w{}``    Shattered bones: `w{}``|left|\n", s.broken, s.shattered);
        if (s.diagnosed && s.fixed) w += "add_smalltext|`2The problem is fixed - close up and stabilize the patient.``|left|\n";
        w += "add_spacer|small|\n";
        for (short tool : TOOLS)
        {
            const long long n = carried(p, tool);
            if (n > 0) w += std::format("add_button_with_icon|tool_{0}|`w{1}``|staticBlueFrame|{0}|{2}|\n", tool, id_to_item(tool).raw_name, n);
            else w += std::format("add_button_with_icon|none_{0}|`8{1}``|staticGreyFrame|{2}||\n", tool, id_to_item(tool).raw_name, EMPTY_TRAY);
        }
        w += "add_button_with_icon||END_LIST|noflags|0||\n";
        if (fix_ready(s)) w += "add_button|fixit|`2Fix It!``|noflags|0|0|\n";
        w += "add_button|giveup|`4Give Up``|noflags|0|0|\nadd_quick_exit|\nend_dialog|surgery|||\n";
        send_varlist(event.peer, { "OnDialogRequest", w });
    }

    ENetPeer *patient_peer(const ::peer &surgeon)
    {
        ENetPeer *found = nullptr;
        if (surgeon.surgery.patient == 0) return nullptr;
        peers(surgeon.recent_worlds.back(), PEER_SAME_WORLD, [&](ENetPeer &e) {
            const ::peer *o = static_cast<::peer*>(e.data);
            if (o && o->user_id == surgeon.surgery.patient) found = &e;
        });
        return found;
    }

    ::world *world_of(const ::peer &p)
    {
        auto w = std::ranges::find(worlds, p.recent_worlds.back(), &::world::name);
        return w == worlds.end() ? nullptr : &*w;
    }

    /* The robot is cut into: used up, win or lose */
    void use_up_robot(ENetEvent &event, ::peer &p)
    {
        if (p.surgery.patient != 0) return; // @note a player patient, not a robot
        ::world *w = world_of(p);
        if (!w || !in_world((int)p.surgery.at.x, (int)p.surgery.at.y)) return;
        ::block &b = w->blocks[cord(p.surgery.at.x, p.surgery.at.y)];
        if (b.fg != SURG_E && b.fg != TRAIN_E) return;
        b.fg = 0;
        send_tile_update(event, ::gamePacket{ .id = 0, .punch = p.surgery.at }, b, *w);
    }

    void fail(ENetEvent &event, const std::string &why)
    {
        ::peer &p = me(event);
        use_up_robot(event, p);
        p.surgery = ::surgery_state{};
        send_varlist(event.peer, { "OnDialogRequest", std::format(
            "set_default_color|`o\nadd_label_with_icon|big|`4Surgery failed``|left|{}|\nadd_textbox|{}|left|\nadd_quick_exit|\nend_dialog|surgery_over|Close||\n", SURG_E, why) });
        on::ConsoleMessage(event.peer, why);
        if (why.find("LICENSE IS REVOKED") != std::string::npos) add_mod(*event.peer, mod_kind::MALPRACTICE, SURG_E, MALPRACTICE_SECONDS);
    }

    void succeed(ENetEvent &event)
    {
        ::peer &p = me(event);
        const bool train = p.surgery.train;
        /* A player patient: 100 Gems and a surgical tool or 1-7 Vaccine Drops (wiki), then Recovering */
        if (ENetPeer *pat = patient_peer(p))
        {
            ::peer &o = *static_cast<::peer*>(pat->data);
            o.gems = (int)std::min<long long>((long long)o.gems + 100, std::numeric_limits<int>::max());
            ENetEvent pe{ .peer = pat };
            const ::slot gift = RandomBetween(0, 1) ? ::slot(TOOLS[RandomRange(0, (int)std::size(TOOLS))], 1) : ::slot(VACCINE_DROP, (short)RandomBetween(1, 7));
            if (inventory_room(o, gift.id) >= gift.count) modify_item_inventory(pe, gift);
            on::ConsoleMessage(pat, std::format("`2{} saved you!`` You got 100 Gems and {} `w{}``.", p.growid, gift.count, id_to_item((u_short)gift.id).raw_name));
            const malady cured = (malady)p.surgery.malady;
            if (cured != malady::NONE && malady_of(o) == cured)
            {
                cure_malady(*pat);
                on::ConsoleMessage(pat, std::format("`2Your {} is cured!``", malady_name(cured)));
                /* "Players who get cured of any malady have a small chance to get a rare prize from the respective malady" */
                if (const short rare = malady_prize(cured); rare && RandomRange(0, 10) == 0 && inventory_room(o, rare) >= 1)
                {
                    modify_item_inventory(pe, ::slot(rare, 1));
                    on::ConsoleMessage(pat, std::format("`9A rare prize from your {}: `w{}``!", malady_name(cured), id_to_item((u_short)rare).raw_name));
                }
                /* The surgeon: Vaccine Drops from curing any malady */
                const short drops = (short)RandomBetween(1, p.surgery.vicious ? 5 : 3);
                if (inventory_room(p, VACCINE_DROP) >= drops) modify_item_inventory(event, ::slot(VACCINE_DROP, drops));
                on::ConsoleMessage(event.peer, std::format("`2You cured {}'s {}!`` You got {} `wVaccine Drop{}``.", o.growid, malady_name(cured), drops, drops > 1 ? "s" : ""));
            }
            add_mod(*pat, mod_kind::RECOVERING, HOSPITAL_BED, cured != malady::NONE ? MALADY_RECOVERY_SECONDS : PLAYER_RECOVERY_SECONDS);
            o.persist();
        }
        use_up_robot(event, p);
        p.surgery = ::surgery_state{};
        std::string got = "a pat on the back (Train-E)";
        if (!train)
        {
            const prize &pr = PRIZES[RandomRange(0, (int)std::size(PRIZES))];
            const short id = pr.id == 0 ? TOOLS[RandomRange(0, (int)std::size(TOOLS))] : pr.id;
            std::vector<::slot> give{ ::slot(id, pr.count) };
            if (pr.common) give.push_back(::slot(CADUCEUS, 1));
            got.clear();
            for (const ::slot &g : give)
            {
                if (inventory_room(p, g.id) >= g.count && (std::ranges::find(p.slots, g.id, &::slot::id) != p.slots.end() || (int)p.slots.size() < p.slot_size))
                    modify_item_inventory(event, g);
                else { object_source = "surgery prize (backpack full)"; add_object(event, g, p.pos, *world_of(p)); }
                got += std::format("{}{} `w{}``", got.empty() ? "" : " and ", g.count, id_to_item((u_short)g.id).raw_name);
            }
            bump_stat(*event.peer, stat::SURGERIES);         // @note Surgeon, Chief Of Surgery, Surgeon General, The Doctor
            legend_track(*event.peer, legend_act::SURGERY, 1);
        }
        p.add_xp(event, has_mod(p, mod_kind::SURGERY_XP_BIG) ? 30 : has_mod(p, mod_kind::SURGERY_XP) ? 26 : 20); // @note Deep-Fried Tropical Ice Cream 50%, Berry Crepes 30% more XP from Surgery
        if (!train) maybe_catch_malady(*event.peer, malady::BROKEN_HEART, 25); // @note "Successfully operating ... gives the surgeon a small chance of catching a malady"
        p.persist();
        security_record(*event.peer, "SURGERY", std::format("success train={} prize={}", train, got), false);
        send_varlist(event.peer, { "OnDialogRequest", std::format(
            "set_default_color|`o\nadd_label_with_icon|big|`2Surgery successful!``|left|{}|\nadd_textbox|The patient is going to be fine. You got {}.|left|\nadd_quick_exit|\nend_dialog|surgery_over|Close||\n", SURG_E, got) });
        on::ConsoleMessage(event.peer, std::format("`2Surgery successful!`` You got {}.", got));
    }

    /* The patient after every move (wiki "Types of Problems") */
    bool progress(ENetEvent &event)
    {
        ::surgery_state &s = me(event).surgery;
        const diagnosis &d = DIAGNOSES[s.diagnosis];
        ++s.moves;
        if (s.slept >= 0) ++s.slept;
        if (s.sleep > 0 && --s.sleep == 0) s.note += " `6The patient is waking up!``";
        if (s.sleep == 0 && s.incisions > 0)
        {
            s.bleeding = 2;
            s.cant_see = true;
            s.note += " `4The patient screams and flails!``";
        }
        if (s.bleeding > 0)
        {
            if (s.bleeding >= 2 || s.hemophiliac || RandomBetween(0, 1) == 0) --s.pulse;
            if (RandomRange(0, s.filthy ? 1 : 2) == 0) s.dirt = std::min(2, s.dirt + 1);
            if (RandomRange(0, 2) == 0) s.cant_see = true;
        }
        else if (s.filthy && RandomRange(0, 3) == 0) s.dirt = std::min(2, s.dirt + 1);
        if (!s.fever && s.dirt > 0 && (s.incisions > 0 || s.bleeding > 0))
        {
            s.fever = true;
            s.note += " `4The patient's temperature is rising!``";
        }
        if (s.fever) s.temp += RandomRange(5, 12) / 10.0f;
        if (s.heart >= 0 && ++s.heart > 2) { fail(event, "The patient was not resuscitated in time. YOUR MEDICAL LICENSE IS REVOKED!"); return false; }
        if (s.heart < 0 && d.heart && s.incisions > 0 && RandomRange(0, 5) == 0) { s.heart = 0; s.note += " `4The patient's heart has stopped!``"; }
        if (s.pulse < 0) { fail(event, "The patient has bled out! YOUR MEDICAL LICENSE IS REVOKED!"); return false; }
        if (s.temp > 110.0f) { fail(event, "The patient has succumbed to infection. YOUR MEDICAL LICENSE IS REVOKED!"); return false; }
        const bool cured = s.diagnosed && !needs_fix(s) && s.broken == 0 && s.shattered == 0 && s.incisions == 0 && s.bleeding == 0 &&
                           s.temp < 100.4f && s.heart < 0 && (!d.flu || !s.fever);
        if (cured) { succeed(event); return false; }
        return true;
    }

    /* One tool: false when it couldn't be used (nothing happens, nothing is spent) */
    bool apply(ENetEvent &event, short tool)
    {
        ::peer &p = me(event);
        ::surgery_state &s = p.surgery;
        const diagnosis &d = DIAGNOSES[s.diagnosis];
        if (s.cant_see && tool != SPONGE) { s.note = "`4You can't see what you are doing!`` Use the Surgical Sponge first."; return false; }
        if (tool == SPLINT && !s.diagnosed) { s.note = "You don't know where the broken bones are - use the Ultrasound first."; return false; }
        if ((tool == PINS || tool == CLAMP) && s.incisions == 0) { s.note = "You need to make an incision first."; return false; }
        if (tool == PINS && !s.diagnosed) { s.note = "You don't know where the shattered bones are - use the Ultrasound first."; return false; }
        if (tool == ANTIBIOTICS && !s.labkit) { s.note = "Use the Lab Kit first to find out which antibiotics to use."; return false; }
        if (tool == SCALPEL && s.sleep == 0) { fail(event, "You just stabbed someone who was fully awake! YOUR MEDICAL LICENSE IS REVOKED!"); return true; }
        if (tool == ANESTHETIC && s.sleep > 0 && s.slept >= 0 && s.slept < 4) { fail(event, "You put the patient to sleep. Permanently."); return true; }

        s.note.clear();
        if (slips(p))
        {
            s.note = std::format("`4{}``", fail_line(tool));
            switch (tool)
            {
                case ANTIBIOTICS: s.temp += 0.8f; s.fever = true; break;
                case TRANSFUSION: s.dirt = std::min(2, s.dirt + 1); break;
                case ANESTHETIC: s.cant_see = true; break;
                case SPLINT: case PINS: s.bleeding = std::max(s.bleeding, 1); s.cant_see = true; break;
                case SCALPEL: ++s.incisions; s.bleeding = std::min(2, s.bleeding + 1); break;
                default: break;
            }
            return true;
        }
        switch (tool)
        {
            case SPONGE: s.cant_see = false; s.note = "You clean up the operation site. You can see clearly now."; break;
            case ANTISEPTIC: s.dirt = 0; s.note = "The operation site is clean."; break;
            case ANESTHETIC: s.sleep = s.hyperactive ? 4 : 10; s.slept = 0; s.note = "The patient is unconscious."; break;
            case SCALPEL:
                ++s.incisions;
                s.bleeding = std::max(s.bleeding, 1);
                s.note = fix_ready(s) ? "You've made enough incisions to fix the problem!" : "You make an incision.";
                if (s.tough && s.incisions == 1) { --s.incisions; s.note = "The patient's tough skin turns the blade - cut again."; }
                break;
            case STITCHES:
                if (s.incisions > 0) { --s.incisions; s.bleeding = s.incisions == 0 ? 0 : std::max(0, s.bleeding - 1); s.note = "You stitch up an incision."; }
                else if (s.bleeding > 0) { --s.bleeding; s.note = "You stitch up the wound."; }
                else s.note = "There's nothing to stitch.";
                break;
            case CLAMP: s.bleeding = std::max(0, s.bleeding - 1); s.note = "You clamp the bleeding vessels."; break;
            case LAB_KIT:
                s.labkit = true;
                if (d.flu) s.diagnosed = true;
                s.note = d.flu ? std::format("The lab results are in: `w{}``!", d.name) : "The lab work shows nothing unusual - you can use antibiotics now.";
                if (s.resistant) s.note += " The patient has an antibiotic-resistant infection.";
                break;
            case ANTIBIOTICS:
                s.temp = std::max(98.6f, s.temp - (s.resistant ? 0.8f : 1.6f));
                if (s.temp <= 99.5f || RandomBetween(0, 1) == 0) s.fever = false;
                s.note = s.fever ? "The fever slows, but keeps climbing." : "The fever is coming down.";
                break;
            case ULTRASOUND:
                if (!d.flu) s.diagnosed = true;
                s.note = d.flu ? "The ultrasound shows nothing wrong inside - maybe a Lab Kit?" : std::format("Diagnosis: `w{}``!", d.name);
                if (s.tough) s.note += " The patient exhibits very tough skin. Possibly a superhero.";
                if (s.filthy) s.note += " The patient is absolutely filthy.";
                if (s.hyperactive) s.note += " The patient is hyperactive.";
                if (s.hemophiliac) s.note += " The patient is a hemophiliac.";
                break;
            case SPLINT:
                if (s.broken > 0) { --s.broken; s.note = "You set a broken bone."; }
                else s.note = "There are no broken bones to set.";
                break;
            case PINS:
                if (s.shattered > 0) { --s.shattered; ++s.broken; s.note = "You pin a shattered bone back together - now it's just broken."; }
                else s.note = "There are no shattered bones.";
                break;
            case TRANSFUSION: s.pulse = std::min(4, s.pulse + 1); s.note = "You give the patient blood. The pulse gets stronger."; break;
            case DEFIBRILLATOR:
                if (s.heart >= 0) { s.heart = -1; s.note = "`2CLEAR!`` The patient's heart is beating again!"; }
                else s.note = "The patient jolts. That wasn't necessary.";
                break;
        }
        return true;
    }
}

void start_surgery(ENetEvent &event, ::world &world, const ::pos &at)
{
    ::peer &p = me(event);
    if (!in_world((int)at.x, (int)at.y)) return;
    const short fg = world.blocks[cord(at.x, at.y)].fg;
    if (fg != SURG_E && fg != TRAIN_E && fg != HOSPITAL_BED) return;
    if (has_mod(p, mod_kind::MALPRACTICE))
        return on::ConsoleMessage(event.peer, "I know it's just a robot, but the authorities don't even trust you operating on that with your malpractice issues.");
    if (fg != HOSPITAL_BED && !tile_access(world, p, (int)at.x, (int)at.y)) return on::ConsoleMessage(event.peer, "`4That robot belongs to someone else.``");
    /* Somebody else on the same robot */
    bool busy = false;
    peers(world.name, PEER_SAME_WORLD, [&](ENetPeer &e) {
        const ::peer *o = static_cast<::peer*>(e.data);
        if (o && o != &p && o->surgery.active && o->surgery.at == at) busy = true;
    });
    if (busy) return on::ConsoleMessage(event.peer, "`4Someone is already operating on that robot.``");
    if (p.surgery.active && p.surgery.world == world.name && p.surgery.at == at) return show(event); // @note back to the operation

    ::surgery_state s{};
    s.active = true;
    s.world = world.name;
    s.at = at;
    s.train = fg == TRAIN_E;
    s.diagnosis = (u_char)RandomRange(0, BASE_DIAGNOSES);
    const diagnosis &d = DIAGNOSES[s.diagnosis];
    s.fever = d.fever;
    s.temp = d.fever ? 100.0f + RandomRange(0, 15) / 10.0f : 98.6f;
    s.bleeding = d.bleeding;
    s.pulse = d.pulse;
    s.broken = d.broken;
    s.shattered = d.shattered;
    s.cuts = d.cuts;
    s.dirt = d.dirt;
    switch (RandomRange(0, 9)) // @note a modifier now and then (wiki "Modifiers of diagnoses")
    {
        case 0: s.tough = true; ++s.cuts; break;
        case 1: s.resistant = true; break;
        case 2: s.filthy = true; break;
        case 3: s.hyperactive = true; break;
        case 4: s.hemophiliac = true; break;
        default: break;
    }
    s.note = "The patient is ready for surgery. Diagnose them, put them under, and get to work!";
    p.surgery = s;
    show(event);
}

void surgery_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer &p = me(event);
    if (!p.surgery.active) return;
    const ::world *w = world_of(p);
    if (!w || w->name != p.surgery.world || !in_world((int)p.surgery.at.x, (int)p.surgery.at.y))
    {
        p.surgery = ::surgery_state{};
        return;
    }
    const short fg = w->blocks[cord(p.surgery.at.x, p.surgery.at.y)].fg;
    if (p.surgery.patient != 0)
    {
        ENetPeer *pat = patient_peer(p);
        if (!pat || fg != HOSPITAL_BED || !can_operate_on(p, *static_cast<::peer*>(pat->data), *const_cast<::world*>(w)))
        {
            p.surgery = ::surgery_state{};
            return on::ConsoleMessage(event.peer, "`4The patient left the operating table!``");
        }
    }
    else if (fg != SURG_E && fg != TRAIN_E)
    {
        p.surgery = ::surgery_state{};
        return on::ConsoleMessage(event.peer, "Someone seems to have smashed your surgical robot.");
    }
    const std::string clicked = hPipe["buttonClicked"];
    if (clicked == "giveup") return fail(event, "You couldn't save them!");
    if (clicked == "fixit")
    {
        if (!fix_ready(p.surgery)) return show(event);
        if (p.surgery.cant_see) { p.surgery.note = "`4You can't see what you are doing!``"; return show(event); }
        if (slips(p)) p.surgery.note = "`4You screwed it up! Try again.``";
        else { p.surgery.fixed = true; p.surgery.note = std::format("`2You fixed the {}!`` Now close up the incisions.", DIAGNOSES[p.surgery.diagnosis].name); }
        if (progress(event)) show(event);
        return;
    }
    if (clicked.starts_with("tool_"))
    {
        const short tool = (short)atoi(clicked.substr(5).c_str());
        if (std::ranges::find(TOOLS, tool) == std::end(TOOLS) || carried(p, tool) < 1) return show(event);
        if (!apply(event, tool)) return show(event);
        if (!p.surgery.active) { modify_item_inventory(event, ::slot(tool, -1)); return; } // @note the operation ended on that tool
        modify_item_inventory(event, ::slot(tool, -1));
        if (progress(event)) show(event);
        return;
    }
    if (clicked.empty()) return; // @note the window was closed: the operation waits, wrench the robot to continue
    show(event);
}

void abandon_surgery(::peer &p)
{
    p.surgery = ::surgery_state{};
}

bool can_operate_on(const ::peer &surgeon, const ::peer &patient, ::world &world)
{
    if (&surgeon == &patient || has_mod(patient, mod_kind::RECOVERING)) return false;
    const int tx = (int)std::floor((patient.pos.x + 16.0f) / 32.0f), ty = (int)std::floor((patient.pos.y + 16.0f) / 32.0f);
    return in_world(tx, ty) && world.blocks[cord(tx, ty)].fg == HOSPITAL_BED;
}

void start_surgery_on(ENetEvent &event, ::world &world, ENetPeer &patient)
{
    ::peer &p = me(event);
    ::peer &o = *static_cast<::peer*>(patient.data);
    if (has_mod(p, mod_kind::MALPRACTICE)) return on::ConsoleMessage(event.peer, "`4You can't operate while your medical license is revoked (Malpractice).``");
    if (!can_operate_on(p, o, world)) return on::ConsoleMessage(event.peer, "`4The patient has to lie on a Hospital Bed (and not be recovering).``");
    const ::pos bed{ std::floor((o.pos.x + 16.0f) / 32.0f), std::floor((o.pos.y + 16.0f) / 32.0f) };
    start_surgery(event, world, bed);
    if (p.surgery.active && p.surgery.at == bed)
    {
        p.surgery.patient = o.user_id;
        if (const malady m = malady_of(o); m != malady::NONE)
        {
            /* The malady is what's operated on; a Vicious one is harder (more bleeding, more to cut) unless the surgeon holds a UV Vaccine */
            ::surgery_state &s = p.surgery;
            s.diagnosis = (u_char)(BASE_DIAGNOSES + (int)m - 1);
            const auto &d = DIAGNOSES[s.diagnosis];
            s.fever = d.fever; s.temp = d.fever ? 101.0f : 98.6f; s.bleeding = d.bleeding; s.pulse = d.pulse;
            s.broken = d.broken; s.shattered = d.shattered; s.cuts = d.cuts; s.dirt = d.dirt;
            s.malady = (u_char)m; s.vicious = malady_vicious(o);
            if (s.vicious && std::ranges::find(p.clothing, (float)8536) == p.clothing.end()) { s.bleeding = std::min(2, s.bleeding + 1); ++s.cuts; s.pulse = std::max(2, s.pulse - 1); }
            s.note = std::format("The patient has {}{}! Diagnose them, put them under, and get to work!", s.vicious ? "a Vicious " : "", malady_name(m));
            show(event); // @note the window again, now for the malady
        }
    }
    on::ConsoleMessage(&patient, std::format("`w{}`` is operating on you! Stay on the bed.", p.growid));
}
