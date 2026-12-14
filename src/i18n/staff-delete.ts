/** Labels for deleting a support ticket or a member (staff only; English and Turkish, English for the other languages). */
export function staffDeleteLabels(locale: string) {
  if (locale === "tr") return {
    deleteTicket: "Talebi sil",
    deleteTicketHint: "Talep ve tüm mesajları kalıcı olarak silinir; Discord'dan açıldıysa oradaki gönderi de silinir.",
    deleteTicketConfirm: "Silmek istediğimden eminim",
    deleteUser: "Üyeyi sil",
    deleteUserHint: "Site hesabı, oyun hesabı ve oturumları kalıcı olarak silinir. Onaylamak için GrowID'yi yaz.",
    deleteUserPlaceholder: "GrowID'yi aynen yaz",
  };
  return {
    deleteTicket: "Delete ticket",
    deleteTicketHint: "The ticket and all its messages are deleted for good; if it came from Discord, the post there goes too.",
    deleteTicketConfirm: "I'm sure I want to delete it",
    deleteUser: "Delete member",
    deleteUserHint: "The website account, the game account and its sessions are deleted for good. Type the GrowID to confirm.",
    deleteUserPlaceholder: "Type the GrowID exactly",
  };
}
