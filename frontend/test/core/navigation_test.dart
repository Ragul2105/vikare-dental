import 'package:dental_clinic/core/auth/auth_controller.dart';
import 'package:dental_clinic/core/models/user.dart';
import 'package:dental_clinic/core/widgets/app_scaffold.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

class _FakeAuth extends AuthController {
  _FakeAuth(super.ref, String role) {
    state = AuthState(
      initialized: true,
      isAuthenticated: true,
      user: UserProfile(id: 'u1', name: 'Test User', role: role),
    );
  }
}

Future<void> _pump(
  WidgetTester tester,
  String role, {
  double width = 1600,
}) async {
  tester.view.physicalSize = Size(width, 1000);
  tester.view.devicePixelRatio = 1.0;
  addTearDown(tester.view.reset);

  // The test environment's fixed-width font is much wider than the app's real
  // font, so the header can report cosmetic overflows. These tests are about
  // which entries appear, so ignore that one warning.
  final original = FlutterError.onError;
  FlutterError.onError = (details) {
    if (details.exceptionAsString().contains('overflowed')) return;
    original?.call(details);
  };
  addTearDown(() => FlutterError.onError = original);

  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        authControllerProvider.overrideWith((ref) => _FakeAuth(ref, role)),
      ],
      child: const MaterialApp(
        home: AppShell(location: '/dashboard', child: SizedBox.expand()),
      ),
    ),
  );
  await tester.pump();
}

void main() {
  testWidgets('admins see the Admin entry in the sidebar', (tester) async {
    await _pump(tester, 'admin');
    expect(find.text('Admin'), findsWidgets);
    expect(find.text('Dashboard'), findsWidgets);
  });

  testWidgets('staff do not see the Admin entry in the sidebar', (
    tester,
  ) async {
    await _pump(tester, 'staff');
    expect(find.text('Dashboard'), findsWidgets);
    expect(find.text('Patient Records'), findsWidgets);
    expect(find.text('Appointments'), findsWidgets);
    // The role badge in the header says STAFF; the nav entry must be gone.
    expect(find.widgetWithText(InkWell, 'Admin'), findsNothing);
  });

  testWidgets('staff on a phone-width layout get a 3-item bottom bar', (
    tester,
  ) async {
    await _pump(tester, 'staff', width: 600);
    final bar = tester.widget<BottomNavigationBar>(
      find.byType(BottomNavigationBar),
    );
    expect(bar.items.map((i) => i.label), [
      'Dashboard',
      'Patient Records',
      'Appointments',
    ]);
  });

  testWidgets('admins get all four bottom-bar items', (tester) async {
    await _pump(tester, 'admin', width: 600);
    final bar = tester.widget<BottomNavigationBar>(
      find.byType(BottomNavigationBar),
    );
    expect(bar.items.length, 4);
  });

  testWidgets('the shell stays mounted while the page changes', (tester) async {
    tester.view.physicalSize = const Size(1600, 1000);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    final original = FlutterError.onError;
    FlutterError.onError = (details) {
      if (details.exceptionAsString().contains('overflowed')) return;
      original?.call(details);
    };
    addTearDown(() => FlutterError.onError = original);

    final router = GoRouter(
      initialLocation: '/dashboard',
      routes: [
        ShellRoute(
          builder: (context, state, child) =>
              AppShell(location: state.uri.path, child: child),
          routes: [
            GoRoute(
              path: '/dashboard',
              builder: (_, _) => const Center(child: Text('dashboard page')),
            ),
            GoRoute(
              path: '/appointments',
              builder: (_, _) => const Center(child: Text('appointments page')),
            ),
          ],
        ),
      ],
    );
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authControllerProvider.overrideWith((ref) => _FakeAuth(ref, 'admin')),
        ],
        child: MaterialApp.router(routerConfig: router),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('dashboard page'), findsOneWidget);
    final shellBefore = tester.element(find.byType(AppShell));

    await tester.tap(find.widgetWithText(InkWell, 'Appointments'));
    await tester.pumpAndSettle();

    expect(find.text('appointments page'), findsOneWidget);
    expect(find.text('dashboard page'), findsNothing);
    // Same element object: the sidebar and header were not rebuilt from scratch.
    expect(tester.element(find.byType(AppShell)), same(shellBefore));
  });
}
