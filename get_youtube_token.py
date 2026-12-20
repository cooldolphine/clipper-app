"""One-time helper: sign in to YouTube and print a refresh token.

Run this on a computer with a web browser:
    pip install google-auth-oauthlib
    python get_youtube_token.py
Paste the printed token into the YT_REFRESH_TOKEN secret. Do not share it.
"""
from google_auth_oauthlib.flow import InstalledAppFlow

client_id = input("OAuth client ID: ").strip()
client_secret = input("OAuth client secret: ").strip()

flow = InstalledAppFlow.from_client_config(
    {"installed": {
        "client_id": client_id,
        "client_secret": client_secret,
        "auth_uri": "https://accounts.google.com/o/oauth2/auth",
        "token_uri": "https://oauth2.googleapis.com/token",
        "redirect_uris": ["http://localhost"],
    }},
    scopes=["https://www.googleapis.com/auth/youtube.upload"],
)
creds = flow.run_local_server(port=0, access_type="offline", prompt="consent")
print("\nYour refresh token (put it in the YT_REFRESH_TOKEN secret):\n")
print(creds.refresh_token)
