export function staffSecurityLabels(locale: string) {
  if (locale === "tr") return {
    founderOnly: "Şifreyi ve kurtarma e-postasını yalnızca kurucu değiştirebilir.",
    changedTitle: "Hesap güvenlik bilgilerin güncellendi",
    changedBody: "Kurucu, hesabının şifresini veya kurtarma e-postasını değiştirdi. Önceki oturumların ve bekleyen doğrulama kodların iptal edildi. Bu değişikliği beklemiyorsan destek ekibine ulaş.",
  };
  return {
    founderOnly: "Only the founder can change passwords and recovery email addresses.",
    changedTitle: "Your account security details were updated",
    changedBody: "The founder changed your password or recovery email. Previous sessions and pending verification codes were revoked. Contact support if you did not expect this change.",
  };
}
