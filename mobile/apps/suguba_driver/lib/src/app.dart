
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'providers.dart';
import 'screens/driver_dashboard_screen.dart';
import 'screens/login_screen.dart';

class SugubaDriverApp extends ConsumerStatefulWidget {
  const SugubaDriverApp({super.key});
  @override
  ConsumerState<SugubaDriverApp> createState() => _SugubaDriverAppState();
}
class _SugubaDriverAppState extends ConsumerState<SugubaDriverApp> {
  @override
  void initState() { super.initState(); Future.microtask(() => ref.read(driverAuthProvider.notifier).restore()); }
  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(driverAuthProvider);
    return MaterialApp(title: 'SuguBa Livreur', debugShowCheckedModeBanner: false,
      theme: ThemeData(colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF183C34),
        primary: const Color(0xFF183C34), secondary: const Color(0xFFC49A55)),
        scaffoldBackgroundColor: const Color(0xFFF5F4EF), useMaterial3: true),
      home: auth.when(loading: () => const Scaffold(body: Center(child: CircularProgressIndicator())),
        error: (error, _) => LoginScreen(initialError: error.toString()),
        data: (session) => session == null ? const LoginScreen() : const DriverDashboardScreen()));
  }
}
