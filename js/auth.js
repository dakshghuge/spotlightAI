/* SpotlightAI - Authentication & User Profile Module */

import { getAuthInstance, isCloudAvailable, saveLocalUser, getLocalUser, ensureUserProfile } from './firebase.js';

let currentUser = null;

export function initAuthUI(onUserStateChanged) {
  const auth = getAuthInstance();

  if (isCloudAvailable() && auth) {
    auth.onAuthStateChanged(async (user) => {
      if (user) {
        currentUser = {
          uid: user.uid,
          name: user.displayName || user.email.split('@')[0],
          email: user.email,
          photoURL: user.photoURL || null
        };

        try {
          await ensureUserProfile(user);
        } catch (profileErr) {
          console.warn('Auth state profile sync failed:', profileErr);
        }
      } else {
        currentUser = null;
      }
      updateAuthUIState();
      if (onUserStateChanged) onUserStateChanged(currentUser);
    });
  } else {
    // Check local storage for demo user
    currentUser = getLocalUser();
    updateAuthUIState();
    if (onUserStateChanged) onUserStateChanged(currentUser);
  }

  setupAuthEventListeners(onUserStateChanged);
}

function updateAuthUIState() {
  const authBtn = document.getElementById('btn-auth-modal');
  const userProfileBtn = document.getElementById('btn-user-profile');
  const userNameSpan = document.getElementById('user-profile-name');

  if (currentUser) {
    if (authBtn) authBtn.style.display = 'none';
    if (userProfileBtn) userProfileBtn.style.display = 'inline-flex';
    if (userNameSpan) userNameSpan.textContent = currentUser.name;
  } else {
    if (authBtn) authBtn.style.display = 'inline-flex';
    if (userProfileBtn) userProfileBtn.style.display = 'none';
  }
}

function setupAuthEventListeners(onUserStateChanged) {
  const modalOverlay = document.getElementById('auth-modal');
  const btnAuthModal = document.getElementById('btn-auth-modal');
  const modalClose = document.getElementById('modal-close-auth');
  const authTabs = document.querySelectorAll('.auth-tab');
  const loginForm = document.getElementById('form-login');
  const registerForm = document.getElementById('form-register');
  const googleBtn = document.getElementById('btn-google-auth');
  const logoutBtn = document.getElementById('btn-logout');

  if (btnAuthModal) {
    btnAuthModal.addEventListener('click', () => {
      modalOverlay.classList.add('active');
    });
  }

  if (modalClose) {
    modalClose.addEventListener('click', () => {
      modalOverlay.classList.remove('active');
    });
  }

  // Auth Tab Switcher
  authTabs.forEach(tab => {
    tab.addEventListener('click', (e) => {
      authTabs.forEach(t => t.classList.remove('active'));
      e.target.classList.add('active');
      const target = e.target.dataset.target;

      document.querySelectorAll('.auth-form-container').forEach(f => f.style.display = 'none');
      document.getElementById(target).style.display = 'block';
    });
  });

  // Login Submit
  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('login-email').value;
      const password = document.getElementById('login-password').value;

      try {
        const auth = getAuthInstance();
        if (isCloudAvailable() && auth) {
          const cred = await auth.signInWithEmailAndPassword(email, password);
          try {
            await ensureUserProfile(cred.user);
          } catch (profileErr) {
            console.warn('User login succeeded but profile ensure failed:', profileErr);
          }
        } else {
          currentUser = { uid: 'demo_' + Date.now(), name: email.split('@')[0], email: email };
          saveLocalUser(currentUser);
          updateAuthUIState();
          if (onUserStateChanged) onUserStateChanged(currentUser);
        }
        if (modalOverlay) modalOverlay.classList.remove('active');
        showToast('Successfully logged in!', 'success');
      } catch (err) {
        showToast('Login failed: ' + err.message, 'error');
      }
    });
  }

  // Register Submit
  if (registerForm) {
    registerForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = document.getElementById('reg-name').value;
      const email = document.getElementById('reg-email').value;
      const password = document.getElementById('reg-password').value;

      try {
        const auth = getAuthInstance();
        if (isCloudAvailable() && auth) {
          const cred = await auth.createUserWithEmailAndPassword(email, password);
          await cred.user.updateProfile({ displayName: name });
          try {
            await ensureUserProfile(cred.user);
          } catch (profileErr) {
            console.warn('User registration succeeded but profile ensure failed:', profileErr);
          }
        } else {
          currentUser = { uid: 'demo_' + Date.now(), name: name, email: email };
          saveLocalUser(currentUser);
          updateAuthUIState();
          if (onUserStateChanged) onUserStateChanged(currentUser);
        }
        if (modalOverlay) modalOverlay.classList.remove('active');
        showToast('Account created successfully!', 'success');
      } catch (err) {
        showToast('Registration failed: ' + err.message, 'error');
      }
    });
  }

  // Google OAuth
  if (googleBtn) {
    googleBtn.addEventListener('click', async () => {
      try {
        const auth = getAuthInstance();
        if (isCloudAvailable() && auth && window.firebase.auth.GoogleAuthProvider) {
          const provider = new firebase.auth.GoogleAuthProvider();
          const cred = await auth.signInWithPopup(provider);
          try {
            await ensureUserProfile(cred.user);
          } catch (profileErr) {
            console.warn('Google login succeeded but profile ensure failed:', profileErr);
          }
        } else {
          currentUser = { uid: 'demo_google_' + Date.now(), name: 'Google User', email: 'user@gmail.com' };
          saveLocalUser(currentUser);
          updateAuthUIState();
          if (onUserStateChanged) onUserStateChanged(currentUser);
          if (modalOverlay) modalOverlay.classList.remove('active');
          showToast('Logged in with local demo account.', 'success');
          return;
        }
        if (modalOverlay) modalOverlay.classList.remove('active');
        showToast('Logged in with Google!', 'success');
      } catch (err) {
        if (err.code === 'auth/unauthorized-domain') {
          const host = window.location.host || window.location.hostname;
          showToast(
            `Google sign-in blocked because ${host} is not authorized for OAuth in Firebase. Add this domain to Authorized Domains in Firebase Console > Authentication > Sign-in method.`,
            'error'
          );
        } else {
          showToast('Google sign-in failed: ' + err.message, 'error');
        }
      }
    });
  }

  // Logout
  if (logoutBtn) {
    logoutBtn.addEventListener('click', async () => {
      const auth = getAuthInstance();
      if (isCloudAvailable() && auth) {
        await auth.signOut();
      } else {
        currentUser = null;
        localStorage.removeItem('spotlightai_local_user');
        updateAuthUIState();
        if (onUserStateChanged) onUserStateChanged(currentUser);
      }
      showToast('Logged out successfully.', 'info');
    });
  }
}

export function getCurrentUser() {
  return currentUser;
}

function showToast(msg, type = 'info') {
  if (window.showToast) window.showToast(msg, type);
}
