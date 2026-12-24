import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  User as FirebaseUser,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as firebaseSignOut,
  onAuthStateChanged,
} from 'firebase/auth';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { auth, db } from '../firebase/config';
import { RoleAssignment, UserProfile, UserRole } from '../types';
import { isDemoModeActive, setDemoModeActive } from '../demo/demoStore';
import { setCurrentAuthRoleForErrors } from '../utils/bengaliUtils';

export const ROOT_OWNER_EMAIL = 'ayanenterprise854@gmail.com';

const DEMO_USER_PROFILE: UserProfile = {
  uid: 'demo-user',
  email: 'demo@ayanenterprise.local',
  displayName: 'ডেমো ইউজার (সকল ক্ষমতা)',
  role: 'admin',
};

interface AuthContextType {
  currentUser: FirebaseUser | null;
  userProfile: UserProfile | null;
  activeRole: UserRole | null;
  loading: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  enterDemoMode: () => void;
  exitDemoMode: () => void;
  logout: () => Promise<void>;
  isRootOwner: boolean;
  isAuthorized: boolean;
  isDemoMode: boolean;
  isOwner: boolean;
  isAdmin: boolean;
  isManager: boolean;
  isDeliveryStaff: boolean;
  canEditBusiness: boolean;
  canDeleteData: boolean;
  canDeleteCoreData: boolean;
  canManageRGB: boolean;
  canViewAllTabs: boolean;
  canManageProducts: boolean;
  canEditProductDetails: boolean;
  canManageExpenses: boolean;
  canCreateInvoices: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isDemoMode, setIsDemoMode] = useState<boolean>(() => isDemoModeActive());
  const [currentUser, setCurrentUser] = useState<FirebaseUser | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [activeRole, setActiveRole] = useState<UserRole | null>(null);
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [loading, setLoading] = useState<boolean>(() => !isDemoModeActive());
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    setCurrentAuthRoleForErrors(isDemoMode ? 'admin' : activeRole);
  }, [isDemoMode, activeRole]);

  useEffect(() => {
    let unsubRoleAssignment: (() => void) | null = null;

    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      if (unsubRoleAssignment) {
        unsubRoleAssignment();
        unsubRoleAssignment = null;
      }

      setCurrentUser(user);
      setAuthError(null);

      if (!user) {
        setUserProfile(null);
        setActiveRole(null);
        setIsAuthorized(false);
        setLoading(false);
        return;
      }

      const normalizedEmail = (user.email || '').trim().toLowerCase();
      const rootOwner = normalizedEmail === ROOT_OWNER_EMAIL;

      if (!normalizedEmail) {
        setUserProfile(null);
        setActiveRole(null);
        setIsAuthorized(false);
        setLoading(false);
        return;
      }

      setLoading(true);
      const roleDocRef = doc(db, 'role_assignments', normalizedEmail);

      unsubRoleAssignment = onSnapshot(
        roleDocRef,
        async (snap) => {
          let resolvedRole: UserRole | null = null;
          let resolvedName = user.displayName || 'ব্যবহারকারী';
          let authorized = false;

          if (snap.exists()) {
            const data = snap.data() as RoleAssignment;
            if (data.role === 'admin' || data.role === 'manager' || data.role === 'delivery_staff') {
              resolvedRole = data.role;
              resolvedName = data.displayName || resolvedName;
              authorized = true;
            }
          } else if (rootOwner) {
            // Root owner always defaults to Admin unless explicitly assigned otherwise
            resolvedRole = 'admin';
            resolvedName = user.displayName || 'অ্যাডমিন (আয়ান এন্টারপ্রাইজ)';
            authorized = true;
          }

          if (authorized && resolvedRole) {
            const profile: UserProfile = {
              uid: user.uid,
              email: normalizedEmail,
              displayName: resolvedName,
              role: resolvedRole,
            };
            setUserProfile(profile);
            setActiveRole(resolvedRole);
            setIsAuthorized(true);

            try {
              await setDoc(
                doc(db, 'users', user.uid),
                {
                  email: normalizedEmail,
                  displayName: resolvedName,
                  role: resolvedRole,
                  createdAt: new Date().toISOString(),
                },
                { merge: true }
              );
            } catch {
              // Non-fatal if user profile sync is skipped
            }
          } else {
            setUserProfile({
              uid: user.uid,
              email: normalizedEmail,
              displayName: user.displayName || 'অননুমোদিত ইউজার',
              role: 'delivery_staff',
            });
            setActiveRole(null);
            setIsAuthorized(false);
          }

          setLoading(false);
        },
        (err) => {
          console.error('Role assignment listener error:', err);
          if (rootOwner) {
            setUserProfile({
              uid: user.uid,
              email: normalizedEmail,
              displayName: user.displayName || 'অ্যাডমিন (আয়ান এন্টারপ্রাইজ)',
              role: 'admin',
            });
            setActiveRole('admin');
            setIsAuthorized(true);
          } else {
            setUserProfile(null);
            setActiveRole(null);
            setIsAuthorized(false);
            setAuthError('আপনার ইউজার ভূমিকা যাচাই করা যায়নি।');
          }
          setLoading(false);
        }
      );
    });

    return () => {
      if (unsubRoleAssignment) unsubRoleAssignment();
      unsubscribeAuth();
    };
  }, []);

  const signInWithGoogle = async () => {
    setAuthError(null);
    setDemoModeActive(false);
    setIsDemoMode(false);
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    await signInWithPopup(auth, provider);
  };

  const enterDemoMode = useCallback(() => {
    setAuthError(null);
    setDemoModeActive(true);
    setIsDemoMode(true);
  }, []);

  const exitDemoMode = useCallback(() => {
    setDemoModeActive(false);
    setIsDemoMode(false);
  }, []);

  const logout = async () => {
    if (isDemoMode) {
      exitDemoMode();
      return;
    }
    try {
      await firebaseSignOut(auth);
      setUserProfile(null);
      setActiveRole(null);
      setIsAuthorized(false);
    } catch (err) {
      console.error('Logout error:', err);
    }
  };

  const normalizedEmail = (currentUser?.email || '').trim().toLowerCase();
  const isRootOwner = !isDemoMode && !!currentUser && normalizedEmail === ROOT_OWNER_EMAIL;
  const isAdmin = isDemoMode || (isAuthorized && activeRole === 'admin');
  const isManager = isDemoMode || (isAuthorized && activeRole === 'manager');
  const isDeliveryStaff = !isDemoMode && isAuthorized && activeRole === 'delivery_staff';

  // Demo User holds ALL permissions isolated in browser localStorage.
  // Real users strictly follow their assigned 3-tier roles (Admin / Manager / DSR).
  const canEditBusiness = isDemoMode || isManager;
  const canDeleteData = isDemoMode || isAdmin || isManager;
  const canDeleteCoreData = isDemoMode || isAdmin;
  const canManageRGB = isDemoMode || isManager || isDeliveryStaff;
  const canViewAllTabs = isDemoMode || isAdmin || isManager;

  const effectiveCurrentUser = isDemoMode
    ? ({
        uid: 'demo-user',
        email: DEMO_USER_PROFILE.email,
        displayName: DEMO_USER_PROFILE.displayName,
      } as unknown as FirebaseUser)
    : currentUser;

  return (
    <AuthContext.Provider
      value={{
        currentUser: effectiveCurrentUser,
        userProfile: isDemoMode ? DEMO_USER_PROFILE : userProfile,
        activeRole: isDemoMode ? 'admin' : activeRole,
        loading: isDemoMode ? false : loading,
        authError,
        signInWithGoogle,
        enterDemoMode,
        exitDemoMode,
        logout,
        isRootOwner,
        isAuthorized: isDemoMode ? true : isAuthorized,
        isDemoMode,
        isOwner: isRootOwner,
        isAdmin,
        isManager,
        isDeliveryStaff,
        canEditBusiness,
        canDeleteData,
        canDeleteCoreData,
        canManageRGB,
        canViewAllTabs,
        canManageProducts: canEditBusiness,
        canEditProductDetails: isDemoMode || isAdmin || isManager,
        canManageExpenses: canEditBusiness,
        canCreateInvoices: canEditBusiness,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
