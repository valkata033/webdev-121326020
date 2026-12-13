import { createApp } from './http/app.mjs';
import { repository } from './data/repository.mjs';
import { authService } from './services/auth.mjs';
import { studyService } from './services/study.mjs';
import { googleAuthService } from './services/google-auth.mjs';
import { recommendationService } from './services/recommendations.mjs';

export function createStudyGroupsApp({ db, google, model, recommendationOptions, ...options }) {
  const data = repository(db);
  const auth = authService(data);
  return createApp({
    ...options,
    auth,
    study: studyService(data),
    google: google && googleAuthService(data, auth, google),
    recommend: recommendationService(data, model, recommendationOptions),
    health: data.ping,
  });
}
