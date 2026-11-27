import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { semRetornoOauth } from "../src/main/servicos/backend";
import { filtrarVariaveis } from "../src/main/servicos/segredos";

describe("retorno OAuth da API embutida", () => {
  it("descarta *_REDIRECT_URL importados do .env de dev (ex.: porta 3002)", () => {
    const env = semRetornoOauth(
      filtrarVariaveis({
        GOOGLE_CLIENT_ID: "id",
        GOOGLE_CALENDAR_REDIRECT_URL: "http://localhost:3002/conectores/agenda/google-calendar/callback",
        GOOGLE_REDIRECT_URL: "http://localhost:3002/conectores/email/gmail/callback",
        GOOGLE_DRIVE_REDIRECT_URL: "http://localhost:3002/conectores/drive/google-drive/callback",
        MICROSOFT_REDIRECT_URL: "http://localhost:3002/conectores/email/outlook/callback",
        SPOTIFY_REDIRECT_URL: "http://127.0.0.1:3002/conectores/musica/spotify/callback",
        SLACK_REDIRECT_URL: "http://localhost:3002/conectores/slack/callback",
      }),
    );
    assert.deepEqual(env, { GOOGLE_CLIENT_ID: "id" });
  });
});
