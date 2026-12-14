#pragma once

/** /renderworld (Growtopia): the world's owner puts a picture of the world on the website. */
extern void cmd_renderworld(ENetEvent& event, const std::string_view text);

/** Answer of the `render_world` dialog ("Render it!"). */
extern void render_world_return(ENetEvent& event, const ::hPipe &hPipe);
