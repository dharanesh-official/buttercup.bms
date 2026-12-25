import React, { useState, useRef, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  SafeAreaView,
  TouchableOpacity,
  TouchableWithoutFeedback,
  StatusBar,
  Animated,
  Dimensions,
  ScrollView,
  Platform,
  Alert
} from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { colors } from './src/theme/colors';
import { MobileAuthProvider, useMobileAuth } from './src/context/MobileAuthContext';
import { MobileSignInScreen } from './src/screens/MobileSignInScreen';

// All Feature Screens
import { DashboardScreen, NavTab } from './src/screens/DashboardScreen';
import { EventsScreen } from './src/screens/EventsScreen';
import { CalendarScreen } from './src/screens/CalendarScreen';
import { ArtistsScreen } from './src/screens/ArtistsScreen';
import { VenuesScreen } from './src/screens/VenuesScreen';
import { BCEFinanceScreen } from './src/screens/BCEFinanceScreen';
import { FeedbackScreen } from './src/screens/FeedbackScreen';
import { UserManagementScreen } from './src/screens/UserManagementScreen';
import { InvoicesScreen } from './src/screens/InvoicesScreen';
import { setupRealtimeSync } from './src/lib/realtimeSync';

import {
  Menu,
  X,
  LayoutDashboard,
  Calendar,
  FolderKanban,
  Users,
  Building2,
  Landmark,
  MessageSquare,
  ShieldCheck,
  Receipt,
  LogOut,
  ChevronRight,
  ArrowLeft,
  User as UserIcon
} from 'lucide-react-native';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SIDEBAR_WIDTH = Math.min(320, Math.floor(SCREEN_WIDTH * 0.82));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false
    }
  }
});

function MobileAppMain() {
  const { user, profile, signOut, isAdmin, isSuperAdmin } = useMobileAuth();
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [prefilledEventDate, setPrefilledEventDate] = useState<string | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  // Animation values for smooth sliding drawer
  const slideAnim = useRef(new Animated.Value(-SIDEBAR_WIDTH)).current;
  const backdropAnim = useRef(new Animated.Value(0)).current;

  // Supabase WebSocket Realtime Synchronization across all tables (authenticated only)
  useEffect(() => {
    if (!user) return;
    const cleanup = setupRealtimeSync(queryClient);
    return () => {
      cleanup();
    };
  }, [user]);

  const openSidebar = () => {
    setIsSidebarOpen(true);
    Animated.parallel([
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 250,
        useNativeDriver: true
      }),
      Animated.timing(backdropAnim, {
        toValue: 1,
        duration: 250,
        useNativeDriver: true
      })
    ]).start();
  };

  const closeSidebar = () => {
    Animated.parallel([
      Animated.timing(slideAnim, {
        toValue: -SIDEBAR_WIDTH,
        duration: 200,
        useNativeDriver: true
      }),
      Animated.timing(backdropAnim, {
        toValue: 0,
        duration: 200,
        useNativeDriver: true
      })
    ]).start(() => {
      setIsSidebarOpen(false);
    });
  };

  const handleSelectNav = (tab: NavTab) => {
    setActiveTab(tab);
    closeSidebar();
  };

  const handleSignOutConfirm = () => {
    closeSidebar();
    Alert.alert('Sign Out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: async () => {
          queryClient.clear();
          await signOut();
        }
      }
    ]);
  };

  // If user is not signed in, show sign-in screen
  if (!user) {
    return <MobileSignInScreen />;
  }

  // Navigation Items matching website
  const navigationItems: {
    id: NavTab;
    label: string;
    icon: any;
    adminOnly?: boolean;
    badge?: string;
  }[] = [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'events', label: 'Events', icon: FolderKanban },
      { id: 'calendar', label: 'Calendar', icon: Calendar },
      { id: 'artists', label: 'Artists', icon: Users },
      { id: 'venues', label: 'Venues', icon: Building2 },
      { id: 'finance', label: 'BCE Finance', icon: Landmark },
      { id: 'feedback', label: 'Self Feedback', icon: MessageSquare },
      {
        id: 'users',
        label: isSuperAdmin ? 'User Management & Audit' : 'Staff Management',
        icon: ShieldCheck,
        adminOnly: true,
        badge: isSuperAdmin ? 'SUPER ADMIN' : 'ADMIN'
      },
      {
        id: 'invoices',
        label: 'Invoice Management',
        icon: Receipt,
        adminOnly: true,
        badge: isSuperAdmin ? 'SUPER ADMIN' : 'ADMIN'
      }
    ];

  // Filter out admin-only items if user is not admin
  const visibleNavItems = navigationItems.filter(item => {
    if (item.adminOnly) {
      return isAdmin;
    }
    return true;
  });

  const getScreenTitle = (tab: NavTab) => {
    switch (tab) {
      case 'dashboard':
        return 'Dashboard';
      case 'events':
        return 'Events Management';
      case 'calendar':
        return 'Production Calendar';
      case 'artists':
        return 'Artist Roster';
      case 'venues':
        return 'Venue Directory';
      case 'finance':
        return 'BCE Cash Book & Finance';
      case 'feedback':
        return 'Self Feedback & Notes';
      case 'users':
        return isSuperAdmin ? 'User Management & Audit' : 'Staff Management';
      case 'invoices':
        return 'Invoice Management';
      default:
        return 'Buttercup Events';
    }
  };

  const userDisplayName = profile?.full_name || user.email?.split('@')[0] || 'Operator';
  const roleDisplay = isSuperAdmin
    ? 'Super Administrator'
    : isAdmin
      ? 'Administrator'
      : 'Staff User';

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      {/* Top Mobile App Header */}
      <View style={styles.topBar}>
        <View style={styles.brandRow}>
          {activeTab !== 'dashboard' && (
            <TouchableOpacity
              style={styles.backButton}
              onPress={() => setActiveTab('dashboard')}
              activeOpacity={0.7}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              accessibilityLabel="Back to Dashboard"
            >
              <ArrowLeft size={18} color={colors.primary} />
            </TouchableOpacity>
          )}

          <View style={styles.logoBox}>
            <Text style={styles.logoLetter}>B</Text>
          </View>
          <View style={styles.headerTitleWrap}>
            <Text style={styles.appName} numberOfLines={1}>
              Buttercup Events
            </Text>
            <Text style={styles.screenSubtitle} numberOfLines={1}>
              {getScreenTitle(activeTab)}
            </Text>
          </View>
        </View>

        {/* User Role Badge */}
        <View style={[
          styles.roleTagWrap,
          isSuperAdmin && styles.roleTagWrapSuperAdmin,
          isAdmin && !isSuperAdmin && styles.roleTagWrapAdmin
        ]}>
          <Text
            style={[
              styles.roleTagText,
              isSuperAdmin && styles.roleTagSuperAdmin,
              isAdmin && !isSuperAdmin && styles.roleTagAdmin
            ]}
          >
            {isSuperAdmin ? 'SUPER ADMIN' : isAdmin ? 'ADMIN' : 'STAFF'}
          </Text>
        </View>
      </View>

      {/* Main Screen Body */}
      <View style={styles.body}>
        {activeTab === 'dashboard' && (
          <DashboardScreen onNavigate={handleSelectNav} />
        )}
        {activeTab === 'events' && (
          <EventsScreen
            prefilledCreateDate={prefilledEventDate}
            onConsumePrefilledDate={() => setPrefilledEventDate(null)}
          />
        )}
        {activeTab === 'calendar' && (
          <CalendarScreen
            onCreateEventForDate={(dateStr) => {
              setPrefilledEventDate(dateStr);
              setActiveTab('events');
            }}
          />
        )}
        {activeTab === 'artists' && <ArtistsScreen />}
        {activeTab === 'venues' && <VenuesScreen />}
        {activeTab === 'finance' && <BCEFinanceScreen />}
        {activeTab === 'feedback' && <FeedbackScreen />}
        {activeTab === 'users' && isAdmin && <UserManagementScreen />}
        {activeTab === 'invoices' && isAdmin && <InvoicesScreen />}
      </View>

      {/* Bottom Quick Touch Navigation */}
      <View style={styles.bottomNav}>
        <TouchableOpacity
          style={styles.navItem}
          onPress={() => setActiveTab('dashboard')}
          activeOpacity={0.7}
        >
          <LayoutDashboard
            size={20}
            color={activeTab === 'dashboard' ? colors.primary : colors.textSecondary}
          />
          <Text
            style={[
              styles.navLabel,
              activeTab === 'dashboard' && styles.navLabelActive
            ]}
          >
            Dashboard
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.navItem}
          onPress={() => setActiveTab('events')}
          activeOpacity={0.7}
        >
          <FolderKanban
            size={20}
            color={activeTab === 'events' ? colors.primary : colors.textSecondary}
          />
          <Text
            style={[
              styles.navLabel,
              activeTab === 'events' && styles.navLabelActive
            ]}
          >
            Events
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.navItem}
          onPress={() => setActiveTab('calendar')}
          activeOpacity={0.7}
        >
          <Calendar
            size={20}
            color={activeTab === 'calendar' ? colors.primary : colors.textSecondary}
          />
          <Text
            style={[
              styles.navLabel,
              activeTab === 'calendar' && styles.navLabelActive
            ]}
          >
            Calendar
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.navItem}
          onPress={() => setActiveTab('finance')}
          activeOpacity={0.7}
        >
          <Landmark
            size={20}
            color={activeTab === 'finance' ? colors.primary : colors.textSecondary}
          />
          <Text
            style={[
              styles.navLabel,
              activeTab === 'finance' && styles.navLabelActive
            ]}
          >
            Finance
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.navItem}
          onPress={openSidebar}
          activeOpacity={0.7}
        >
          <Menu size={20} color={colors.textSecondary} />
          <Text style={styles.navLabel}>More</Text>
        </TouchableOpacity>
      </View>

      {/* Collapsible Slide-in Sidebar Drawer Overlay */}
      {isSidebarOpen && (
        <View style={StyleSheet.absoluteFillObject} pointerEvents="box-none">
          {/* Dimmed Backdrop */}
          <TouchableWithoutFeedback onPress={closeSidebar}>
            <Animated.View
              style={[
                styles.backdrop,
                {
                  opacity: backdropAnim
                }
              ]}
            />
          </TouchableWithoutFeedback>

          {/* Animated Sidebar Drawer Container */}
          <Animated.View
            style={[
              styles.sidebarContainer,
              {
                width: SIDEBAR_WIDTH,
                transform: [{ translateX: slideAnim }]
              }
            ]}
          >
            <SafeAreaView style={styles.sidebarInner}>
              {/* Sidebar Header */}
              <View style={styles.sidebarHeader}>
                <View style={styles.sidebarBrandRow}>
                  <View style={styles.logoBox}>
                    <Text style={styles.logoLetter}>B</Text>
                  </View>
                  <View>
                    <Text style={styles.sidebarAppName}>Buttercup Events</Text>
                    <Text style={styles.sidebarAppSub}>Management Portal</Text>
                  </View>
                </View>
                <TouchableOpacity
                  style={styles.closeButton}
                  onPress={closeSidebar}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <X size={20} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              {/* Navigation Menu Options List */}
              <ScrollView
                style={styles.sidebarNavList}
                contentContainerStyle={styles.sidebarNavContent}
                showsVerticalScrollIndicator={false}
              >
                <Text style={styles.navSectionHeading}>NAVIGATION MODULES</Text>

                {visibleNavItems.map(item => {
                  const isActive = activeTab === item.id;
                  const IconComponent = item.icon;

                  return (
                    <TouchableOpacity
                      key={item.id}
                      style={[
                        styles.sidebarNavItem,
                        isActive && styles.sidebarNavItemActive
                      ]}
                      onPress={() => handleSelectNav(item.id)}
                      activeOpacity={0.7}
                    >
                      <View style={styles.sidebarNavLeft}>
                        <IconComponent
                          size={18}
                          color={isActive ? colors.primary : '#4B5563'}
                        />
                        <Text
                          style={[
                            styles.sidebarNavText,
                            isActive && styles.sidebarNavTextActive
                          ]}
                        >
                          {item.label}
                        </Text>
                      </View>

                      {item.badge ? (
                        <View style={styles.navBadge}>
                          <Text style={styles.navBadgeText}>{item.badge}</Text>
                        </View>
                      ) : (
                        isActive && (
                          <ChevronRight size={16} color={colors.primary} />
                        )
                      )}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              {/* Sidebar User Footer */}
              <View style={styles.sidebarFooter}>
                <View style={styles.userInfoBox}>
                  <View style={styles.userAvatar}>
                    <Text style={styles.userAvatarLetter}>
                      {userDisplayName.charAt(0).toUpperCase()}
                    </Text>
                  </View>
                  <View style={styles.userDetails}>
                    <Text style={styles.userNameText} numberOfLines={1}>
                      {userDisplayName}
                    </Text>
                    <View style={styles.userRoleRow}>
                      <Text style={styles.userRoleText}>{roleDisplay}</Text>
                      <View style={styles.onlineDot} />
                    </View>
                  </View>
                </View>

                {/* Sign Out Button */}
                <TouchableOpacity
                  style={styles.sidebarSignOutButton}
                  onPress={handleSignOutConfirm}
                  activeOpacity={0.7}
                >
                  <LogOut size={16} color={colors.primary} />
                  <Text style={styles.sidebarSignOutText}>Sign Out</Text>
                </TouchableOpacity>
              </View>
            </SafeAreaView>
          </Animated.View>
        </View>
      )}
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <MobileAuthProvider>
        <MobileAppMain />
      </MobileAuthProvider>
    </QueryClientProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF'
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    elevation: 2,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3
  },
  hamburgerButton: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0'
  },
  backButton: {
    marginRight: 6,
    padding: 6,
    borderRadius: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FEE2E2'
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1
  },
  logoBox: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 2
  },
  logoLetter: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 18
  },
  headerTitleWrap: {
    flex: 1
  },
  appName: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.2
  },
  screenSubtitle: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '600'
  },
  roleTagWrap: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#F1F5F9'
  },
  roleTagWrapSuperAdmin: {
    backgroundColor: '#F5F3FF',
    borderWidth: 1,
    borderColor: '#DDD6FE'
  },
  roleTagWrapAdmin: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA'
  },
  roleTagText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#475569',
    letterSpacing: 0.3
  },
  roleTagSuperAdmin: {
    color: '#7C3AED'
  },
  roleTagAdmin: {
    color: colors.primary
  },
  body: {
    flex: 1,
    backgroundColor: '#F8FAFC'
  },
  bottomNav: {
    flexDirection: 'row',
    height: 62,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingBottom: Platform.OS === 'ios' ? 4 : 0
  },
  navItem: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    flex: 1,
    height: '100%'
  },
  navLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B'
  },
  navLabelActive: {
    color: colors.primary,
    fontWeight: '700'
  },

  // Backdrop overlay
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    zIndex: 99
  },

  // Sliding Drawer Container
  sidebarContainer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#FFFFFF',
    zIndex: 100,
    shadowColor: '#000',
    shadowOffset: { width: 4, height: 0 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 16
  },
  sidebarInner: {
    flex: 1,
    flexDirection: 'column',
    justifyContent: 'space-between'
  },
  sidebarHeader: {
    height: 60,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.border
  },
  sidebarBrandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  sidebarAppName: {
    fontSize: 15,
    fontWeight: '900',
    color: colors.textPrimary,
    lineHeight: 18
  },
  sidebarAppSub: {
    fontSize: 11,
    color: colors.textSecondary
  },
  closeButton: {
    padding: 6,
    borderRadius: 6,
    backgroundColor: '#F3F4F6'
  },
  sidebarNavList: {
    flex: 1
  },
  sidebarNavContent: {
    paddingVertical: 12,
    paddingHorizontal: 10,
    gap: 4
  },
  navSectionHeading: {
    fontSize: 10,
    fontWeight: '800',
    color: '#9CA3AF',
    letterSpacing: 0.8,
    paddingHorizontal: 12,
    paddingVertical: 8
  },
  sidebarNavItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 6,
    backgroundColor: 'transparent'
  },
  sidebarNavItemActive: {
    backgroundColor: '#FEF2F2',
    borderLeftWidth: 3,
    borderLeftColor: colors.primary
  },
  sidebarNavLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1
  },
  sidebarNavText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#374151'
  },
  sidebarNavTextActive: {
    color: colors.primary,
    fontWeight: '800'
  },
  navBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: '#EDE9FE'
  },
  navBadgeText: {
    fontSize: 8,
    fontWeight: '800',
    color: '#6D28D9'
  },
  sidebarFooter: {
    padding: 14,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: '#FFFFFF',
    gap: 10
  },
  userInfoBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#F9FAFB',
    padding: 10,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E5E7EB'
  },
  userAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center'
  },
  userAvatarLetter: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 14
  },
  userDetails: {
    flex: 1
  },
  userNameText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary
  },
  userRoleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2
  },
  userRoleText: {
    fontSize: 10,
    color: colors.textSecondary
  },
  onlineDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#10B981'
  },
  sidebarSignOutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 6,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA'
  },
  sidebarSignOutText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary
  }
});
