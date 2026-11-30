# BlackNode Developer Verification Setup

This backend keeps the Developer Code out of the public HTML repository.

## Project
Firebase project: `blacknode-f3630`

## Deploy from a computer with Firebase CLI
1. Install Firebase CLI and sign in:
   `npm install -g firebase-tools`
   `firebase login`
2. In the repository folder, select the project:
   `firebase use blacknode-f3630`
3. Set the private one-time code. Do not put it in HTML, JavaScript, GitHub, screenshots, or chat:
   `firebase functions:secrets:set DEVELOPER_CLAIM_CODE`
   Enter a long random code when prompted.
4. Install backend dependencies and deploy:
   `cd functions && npm install && cd ..`
   `firebase deploy --only functions`

## Callable functions
- `claimDeveloper`: verifies the private code and binds the one-time claim to the first authenticated Firebase UID. The same UID can retry if setting the custom claim temporarily fails.
- `developerStatus`: reports whether the signed-in account has the server-issued Developer claim.
- `setDeveloperAnnouncement`: developer-only example admin action.

## Important
- The secret is stored in Firebase Secret Manager, never in the public HTML.
- The Developer role is a Firebase Auth custom claim set by the Admin SDK.
- The frontend still needs to call these functions and display the badge / Developer Panel. Do not treat a client-side username check or a public database field as authorization.
- Firebase Realtime Database Security Rules must separately protect any admin-managed data. The callable functions above enforce their own authorization checks.
