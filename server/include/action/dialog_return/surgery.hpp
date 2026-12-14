#pragma once

/*
  SURGERY (Growtopia, Growtopia wiki "Guide:Surgery").

  Wrench a Surg-E (or a Train-E) and operate: thirteen surgical tools, one at a
  time, against the patient's pulse, temperature, bleeding, incisions, the
  operation site, visibility, consciousness and the diagnosis that the
  Surgical Ultrasound (or the Lab Kit for the flus) reveals. Tools can slip
  (a "skill fail") less often the more surgeries you have done. The patient
  is saved when the problem is fixed, the bones are set, the incisions closed,
  no blood is lost, the temperature is below 100.4 and the heart beats;
  otherwise you lose your license for a while (Malpractice). A Surg-E is used
  once, win or lose, and pays a prize (common prizes come with a Caduceus);
  a Train-E is practice.
*/

constexpr short SURG_E = 4296, TRAIN_E = 8558;

/** Wrench on a Surg-E / Train-E: the operation begins. */
extern void start_surgery(ENetEvent &event, ::world &world, const ::pos &at);

/** The operating window's answers (dialog "surgery"). */
extern void surgery_return(ENetEvent &event, const ::hPipe &hPipe);

/** Wrench menu on a player standing on a Hospital Bed: "Perform Surgery". */
extern bool can_operate_on(const ::peer &surgeon, const ::peer &patient, ::world &world);
extern void start_surgery_on(ENetEvent &event, ::world &world, ENetPeer &patient);

/** The surgery a player is doing (memory only) ends when they leave the world or log out. */
extern void abandon_surgery(::peer &p);
