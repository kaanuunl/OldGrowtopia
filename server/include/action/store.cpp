#include "pch.hpp"
#include "store.hpp"
#include "onVariant/SetBux.hpp"
#include "database/shouhin.hpp"
#include "starter_pack.hpp"
#include "automate/events.hpp"

/*
  Memberships (the 1-Year Subscription and the Royal Grow Pass) and the packs
  Growtopia sells for real money are bought on the website with OldToken:
  their buttons open the site in the browser (label "Buy with OldToken"),
  like Growtopia's own "Open Shop" button. The site delivers the token; using
  it starts the perks (dialog_return/premium.cpp).
*/
static std::string site_url()
{
    const char *url = std::getenv("PUBLIC_SITE_URL");
    std::string out = (url && *url) ? url : "https://oldgrowtopia.com";
    while (!out.empty() && out.back() == '/') out.pop_back();
    return out;
}

/*
  THE STORE'S TABS, as in Growtopia's current store (photos of the real game,
  2026-11): Gems & VIP, Player Items, World Building, Activities, Creativity,
  Grow Tokens, Grow Vouchers. Their pictures are rows of the client's
  btn_shop2.rttex (0 Gems & VIP, 1 Player Items, 2 Grow Tokens, 3 World
  Building, 4 Activities, 5 Creativity, 6 Grow Vouchers); a tap sends
  action|buy with the button's name minus "_menu".
*/
std::string store_tabs(int selected)
{
    struct tab { const char *btn, *label; int row; };
    static constexpr tab tabs[] = {
        { "main_menu", "Gems & VIP", 0 }, { "player_menu", "Player Items", 1 }, { "locks_menu", "World Building", 3 },
        { "activities_menu", "Activities", 4 }, { "creativity_menu", "Creativity", 5 }, { "token_menu", "Grow Tokens", 2 },
        { "voucher_menu", "Grow Vouchers", 6 },
    };
    std::string out = "enable_tabs|1\n";
    for (int i = 0; i < (int)std::size(tabs); ++i)
        out += std::format("add_tab_button|{}|{}|interface/large/btn_shop2.rttex||{}|{}|0|0||||-1|-1|||0|0|CustomParams:|\n",
            tabs[i].btn, tabs[i].label, i == selected ? 1 : 0, tabs[i].row);
    return out;
}

/*
  A product's button. Gems in the price field (Growtokens as a negative
  price), Grow Vouchers in the client's voucherCost field (index 24 of
  add_button: 23 is pveCost) - the client then draws the voucher card and its
  Buy sends action|buy, which it does only for a button with one of these
  costs.
*/
std::string store_button(const shouhin &product, int backpack_cost)
{
    const bool vouchers = product.currency == ::currency::VOUCHERS;
    const int gems = vouchers ? 0 : (product.btn == "upgrade_backpack" ? backpack_cost : product.cost);
    return std::format("add_button|{}|{}|{}|{}|{}|{}|{}|0|||-1|-1||-1|-1||1||||||0|{}|CustomParams:|\n",
        product.btn, product.name, product.rttx, product.description, product.tex1, product.tex2, gems, vouchers ? product.cost : 0);
}

static std::string button_of(const std::string &btn)
{
    const shouhin *product = find_shouhin(btn);
    return product ? store_button(*product, 0) : std::string{};
}

void store_home(ENetEvent &event, std::string_view selection)
{
    /*
      Every store button opens the store (Growtopia): the gems at the right send
      location|gem, the backpack's STORE button its own location - only `gem`
      used to open it, so the backpack's button did nothing.

      Gems & VIP, in the real store's order: the Featured header and the Grow
      Pass banner, the Grow Voucher items, then Gems and VIP items, the gem
      packs and the memberships (bought on the website with OldToken).
    */
    const ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    if (!pPeer) return;
    const std::string site = site_url();
    std::string page = "set_description_text|Welcome to the `2Growtopia Store``! Select the item you'd like more info on.`o `wThanks for being a supporter of Growtopia!\n";
    page += store_tabs(0);
    page += "add_banner|interface/large/gui_shop_featured_header.rttex|0|1|\n";
    /*
      The Grow Pass banner comes right after the Featured header, alone on its
      row (the real store). A button before it shares the row: the banner was
      squeezed into what was left of it. A tap sends action|battlepasspopup
      (the Grow Pass window, grow_pass.cpp).
    */
    page += "add_image_button|image_button_battlepass_banner|interface/large/gui_shop_grow_pass.rttex|bannerlayout|OPENDIALOG|battlepasspopup||\n";
    /* The running events' packs come first, as Growtopia features them for the event's days (store.txt "event:<key>") */
    for (const auto &[tab, product] : shouhin_tachi)
        if (product.event >= 0 && event_on((game_event)product.event)) page += store_button(product, 0);
    page += starter_pack_button(*pPeer); // @note new accounts' daily pack (action/starter_pack.cpp)
    for (const char *btn : { "soulbinder", "ancestral_plane", "corrupted_set", "guardian_charm", "small_seed_collection_v", "vending_machine_x10" })
        page += button_of(btn);
    page += std::format("add_button|rt_grope_battlepass_bundle01|Royal Grow Pass|interface/large/store_buttons/store_buttons37.rttex|{0}/panel/premium?item=royal_pass|4|2|0|0|Buy with OldToken||-1|-1|interface/large/gui_shop_buybanner.rttex|0|1|`2You Get:`` 1 Royal Grow Pass Token.<CR><CR>`5Description:`` Play to earn points and level up your Grow Pass to earn rewards. Consume to earn exclusive `5Royal`` rewards as you level up your Grow Pass as well as unlocking all daily bonuses and exclusive `5Royal Perks`` for the entire month. Upon consuming you will instantly receive `2300 Free`` points towards your pass progress. Note: The token is `#UNTRADEABLE``.<CR><CR>`9Bought on the OldGrowtopia website with OldToken.``|1||||||0|0|CustomParams:|\n", site);
    page += button_of("auction_block");
    page += button_of("pristine_scanner");
    page += button_of("pet_battle_pack");
    page += std::format("add_button|rt_grope_supply_bundle05|`oScrolls Value Pack``|interface/large/store_buttons/store_buttons42.rttex|{0}/panel/premium?item=scrolls_pack|2|1|0|0|Buy with OldToken||-1|-1||-1|-1|`5Description:`` 20 Scrolls. Buy it with OldToken in the store on oldgrowtopia.com.|1||||||0|0|CustomParams:|\n", site);
    page += std::format("add_button|rt_grope_supply_bundle04|`oDungeon Pass``|interface/large/store_buttons/store_buttons42.rttex|{0}/panel/premium?item=dungeon_pass|1|5|0|0|Buy with OldToken||-1|-1||-1|-1|`5Description:`` The Dungeon Pass. Buy it with OldToken in the store on oldgrowtopia.com.|1||||||0|0|CustomParams:|\n", site);
    page += "add_banner|interface/large/gui_shop_featured_header.rttex|0|2|\n";
    page += std::format("add_button|gems_glory|Road To Glory|interface/large/store_buttons/store_buttons30.rttex|{0}/panel/premium?item=road_to_glory|0|0|0|0|Buy with OldToken||-1|-1|/interface/large/gui_shop_buybanner.rttex|1|0|`2You Get:`` Road To Glory: 24,000,000 Gems, every level reward at once.<CR>`5Description:`` Earn Gem rewards when you level up. Every 10 levels you will get additional Gem rewards up to Level 50! Claim all rewards instantly if you are over level 50!! 1.92M Gems in total!!|1||||||0|0|CustomParams:|\n", site);
    page += std::format("add_button|gems_bundle06|Gem Abundance|interface/large/store_buttons/store_buttons37.rttex|{0}/panel/premium?item=gems_abundance|2|1|0|0|Buy with OldToken||-1|-1||-1|-1|`2You Get:`` 17,500,000 Gems, 3,680 World Locks, 10 Growtokens and 5 Megaphones.<CR><CR>`5Description:`` Get an abundance of gems to add to your wealth. World Locks go into your World Lock wallet. Please make sure you have room in your inventory to receive these items.|1||||||0|0|CustomParams:|\n", site);
    page += std::format("add_button|gems_bundle05|Gem Bounty|interface/large/store_buttons/store_buttons34.rttex|{0}/panel/premium?item=gems_bounty|0|6|0|0|Buy with OldToken||-1|-1||-1|-1|`2You Get:`` 9,000,000 Gems, 2,100 World Locks, 6 Growtokens and 3 Megaphones.<CR><CR>`5Description:`` Get a plethora of gems to add to your wealth. World Locks go into your World Lock wallet. Please make sure you have room in your inventory to receive these items.|1||||||0|0|CustomParams:|\n", site);
    page += std::format("add_button|gems_rain|It's Rainin' Gems|interface/large/store_buttons/store_buttons.rttex|{0}/panel/premium?item=gems_rain|1|5|0|0|Buy with OldToken||-1|-1||-1|-1|`2You Get:`` 2,500,000 Gems, 630 World Locks, 2 Growtokens and 1 Megaphone.<CR><CR>`5Description:`` All the gems you could ever want and more plus 630 World Locks, 2 Growtokens and a Megaphone to tell the whole world about it. World Locks go into your World Lock wallet. Please make sure you have room in your inventory to receive these items.|1||||||0|0|CustomParams:|\n", site);
    page += std::format("add_button|gems_fountain|Gem Fountain|interface/large/store_buttons/store_buttons2.rttex|{0}/panel/premium?item=gems_fountain|0|2|0|0|Buy with OldToken||-1|-1||-1|-1|`2You Get:`` 900,000 Gems, 260 World Locks and 1 Growtoken.<CR><CR>`5Description:`` Get a pile of Gems to shop to your hearts desire, 260 World Locks and 1 Growtoken. World Locks go into your World Lock wallet. Please make sure you have room in your inventory to receive these items.|1||||||0|0|CustomParams:|\n", site);
    page += std::format("add_button|gems_chest|Chest o' Gems|interface/large/store_buttons/store_buttons.rttex|{0}/panel/premium?item=gems_chest|0|5|0|0|Buy with OldToken||-1|-1||-1|-1|`2You Get:`` 250,000 Gems and 84 World Locks.<CR><CR>`5Description:`` Get a chest containing gems and 84 World Locks. Please make sure you have room in your inventory to receive these items.|1||||||0|0|CustomParams:|\n", site);
    page += std::format("add_button|grow_shop|`oOldGrowtopia Store``|interface/large/store_buttons/store_buttons36.rttex|{0}/panel/store|1|1|0|0|Open Shop||-1|-1|interface/large/gui_shop_buybanner.rttex|0|1|Buy Gems, World Locks and memberships with OldToken in the OldGrowtopia store on the website. This opens oldgrowtopia.com in your browser.|1||||||0|0|CustomParams:|\n", site);
    page += "add_banner|interface/large/gui_shop_featured_header.rttex|0|3|\n";
    page += std::format("add_button|365d|`o1-Year Subscription Token``|interface/large/store_buttons/store_buttons28.rttex|{0}/panel/premium?item=365d|0|2|0|0|Buy with OldToken||-1|-1|interface/large/gui_shop_buybanner.rttex|0|1|`2You Get:`` 1x 1-Year Subscription Token , and 33 Growtokens. <CR><CR>`5Description:`` One full year of special treatment AND 33 Growtokens upfront! You'll get 70 season tokens (as long as there's a seasonal clash running), 9600 gems, and 1 World Lock every day and a chance of doubling any XP earned, growtime reduction on all seeds planted and Exclusive Skins!<CR><CR>`9Bought on the OldGrowtopia website with OldToken.``|1||||||0|0|CustomParams:|\n", site);
    page += "add_button|redeem_code|Redeem Code|interface/large/store_buttons/store_buttons40.rttex|OPENDIALOG&showredeemcodewindow|1|5|0|0|||-1|-1||-1|-1||1||||||0|0|CustomParams:|\n";
    if (!selection.empty()) page += std::format("select_item|{}\n", selection);

    on::SetVouchers(*event.peer); // @note the store header's Grow Voucher card
    send_varlist(event.peer, { "OnStoreRequest", page });
}

void action::store(ENetEvent& event, const std::string& header)
{
    store_home(event, "");
}
