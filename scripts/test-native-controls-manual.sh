#!/usr/bin/env bash
# Human-assisted standard-client check, based on diagnosing-bugs' HITL loop.
# Never enter passwords, account identifiers, tokens or private chat here.
# Exit 0: user observed every case passing; 1: observed feature failure;
# 2: client/environment unavailable or an observation was skipped.
# This does NOT replace native-client automation or protocol regression tests.
set -euo pipefail

step() {
  printf '\n>>> %s\n' "$1"
  read -r -p '    [Tamamlaninca Enter] ' _
}

capture() {
  local var="$1" question="$2" answer
  while true; do
    printf '\n>>> %s\n' "$question"
    read -r -p '    [evet/hayir/atlanamiyor] > ' answer
    case "$answer" in
      evet|hayir|atlanamiyor) printf -v "$var" '%s' "$answer"; return ;;
      *) printf 'Yalnizca evet, hayir veya atlanamiyor yazin.\n' ;;
    esac
  done
}

printf 'Standart Growtopia: /ghost asagi ok ve PC tus atamasi kontrolu\n'
printf 'Yanitlar insan gozlemidir; paket testi veya otomatik ekran dogrulamasi degildir.\n'
capture CLIENT_READY 'Standart istemci fiziksel cihazda oyun ekranina kadar acilabiliyor mu?'
if [[ "$CLIENT_READY" != evet ]]; then
  printf '\nRESULT=BLOCKED\nCLIENT_READY=%s\n' "$CLIENT_READY"
  exit 2
fi

step 'Kendiniz bir test yetkili hesabiyla giris yapin. Yeniden baglanip bos bir test worldune girin. /ghost ve /invis baslangicta kapali olsun. Kimlik bilgilerinizi bu terminale yazmayin.'
capture NORMAL_HIDDEN 'Iki mod da kapaliyken ayri asagi ok gizli mi?'
step '/invis yazin; /ghost kapali kalsin.'
capture INVIS_HIDDEN 'Yalnizca /invis acikken ayri asagi ok hala gizli mi?'
step '/invis ile gorunurlugu geri acin; sonra /ghost yazin.'
capture GHOST_VISIBLE 'Yalnizca /ghost acikken normal ziplama dugmesinin hemen solunda, sag-sol oklariyla ayni tarzda ayri asagi ok gorunuyor mu?'
capture GHOST_HOLD_RELEASE 'Bu oka basili tutmak asagi hareket ettiriyor ve birakmak bu hareketi durduruyor mu?'
step '/ghost acik kalirken /invis yazin.'
capture BOTH_VISIBLE 'Iki mod da acikken ziplama dugmesinin solundaki ayni asagi ok gorunmeye ve calismaya devam ediyor mu?'
step '/ghost yazarak sadece ghost modunu kapatin; /invis acik kalsin.'
capture GHOST_OFF_HIDDEN '/ghost kapaninca asagi ok kayboldu mu?'

capture PC_BINDING 'PC admini worldden cikmadan oyun Ayarlar > Edit Hotkeys menusunde Move Down / Asagi satirindan bir tus secip kaydedebiliyor mu? PC testi yapamiyorsaniz atlanamiyor yazin.'
KEY_HOLD_RELEASE=atlanamiyor
KEY_GHOST_ONLY=atlanamiyor
if [[ "$PC_BINDING" == evet ]]; then
  step '/ghost yazarak ghost modunu acin ve sohbeti kapatin. Ayarlardan sectiginiz tusu basili tutup birakin.'
  capture KEY_HOLD_RELEASE 'Sectiginiz tus asagi hareketi baslatip birakilinca durduruyor mu?'
  step '/ghost modunu kapatin ve ayni tusu tekrar deneyin.'
  capture KEY_GHOST_ONLY 'Tus artik ghost asagi hareketini yaptirmiyor mu?'
fi

step 'Testi bitirirken /ghost kapali kalsin; /invis yazarak gorunurlugu geri acin.'

result=PASS
for name in NORMAL_HIDDEN INVIS_HIDDEN GHOST_VISIBLE GHOST_HOLD_RELEASE BOTH_VISIBLE GHOST_OFF_HIDDEN PC_BINDING KEY_HOLD_RELEASE KEY_GHOST_ONLY; do
  value="${!name}"
  printf '%s=%s\n' "$name" "$value"
  if [[ "$value" == hayir ]]; then result=FAIL
  elif [[ "$value" == atlanamiyor && "$result" == PASS ]]; then result=INCOMPLETE
  fi
done
printf 'OBSERVATION_SOURCE=human\nRESULT=%s\n' "$result"
case "$result" in PASS) exit 0 ;; FAIL) exit 1 ;; *) exit 2 ;; esac
