/** Gem grants on the staff user list (developers and the founder; English and Turkish, English for the other languages). */
export function staffGemLabels(locale: string) {
  if (locale === "tr") return {
    gems: "Gems ekle",
    gemsHint: "Oyundaki gem bakiyesine eklenir (eksi değer düşer); oyuncu oyundaysa saniyeler içinde, değilse girişte işlenir.",
    developerOnly: "OldToken ve gems yalnızca developer ve founder tarafından düzenlenebilir.",
  };
  return {
    gems: "Add gems",
    gemsHint: "Added to the in-game gem balance (a minus value takes away); applied within seconds in the game, or at the next login.",
    developerOnly: "OldToken and gems can only be edited by developers and the founder.",
  };
}
