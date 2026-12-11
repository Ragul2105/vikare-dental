import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';

import '../theme/app_colors.dart';

/// Holds the strokes drawn on a [SignaturePad] and exports them as a PNG.
class SignatureController extends ChangeNotifier {
  final List<List<Offset>> _strokes = <List<Offset>>[];
  Size _canvasSize = Size.zero;

  List<List<Offset>> get strokes => List.unmodifiable(_strokes);

  /// True once something resembling a signature (not a stray tap) is drawn.
  bool get hasSignature =>
      _strokes.fold<int>(0, (total, stroke) => total + stroke.length) >= 8;

  void _begin(Offset point) {
    _strokes.add(<Offset>[point]);
    notifyListeners();
  }

  void _extend(Offset point) {
    if (_strokes.isEmpty) return;
    _strokes.last.add(point);
    notifyListeners();
  }

  void clear() {
    _strokes.clear();
    notifyListeners();
  }

  /// Renders the signature in dark ink on a transparent background.
  Future<Uint8List?> toPng({double pixelRatio = 2}) async {
    if (!hasSignature || _canvasSize.isEmpty) return null;
    final recorder = ui.PictureRecorder();
    final canvas = Canvas(recorder)..scale(pixelRatio);
    _SignaturePainter.paintStrokes(canvas, _strokes, Colors.black);
    final picture = recorder.endRecording();
    final image = await picture.toImage(
      (_canvasSize.width * pixelRatio).ceil(),
      (_canvasSize.height * pixelRatio).ceil(),
    );
    final data = await image.toByteData(format: ui.ImageByteFormat.png);
    image.dispose();
    picture.dispose();
    return data?.buffer.asUint8List();
  }
}

/// A box the patient or dentist signs in with a finger or stylus.
class SignaturePad extends StatelessWidget {
  const SignaturePad({
    super.key,
    required this.controller,
    this.height = 170,
    this.placeholder = 'Sign here',
  });

  final SignatureController controller;
  final double height;
  final String placeholder;

  @override
  Widget build(BuildContext context) {
    return Container(
      height: height,
      decoration: BoxDecoration(
        color: Colors.white,
        border: Border.all(color: AppColors.border, width: 1.4),
        borderRadius: BorderRadius.circular(12),
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(12),
        child: LayoutBuilder(
          builder: (context, constraints) {
            controller._canvasSize = Size(
              constraints.maxWidth,
              constraints.maxHeight,
            );
            return AnimatedBuilder(
              animation: controller,
              builder: (context, _) => Stack(
                children: [
                  Positioned.fill(
                    // Win the gesture arena on touch-down so the surrounding
                    // page never scrolls while someone is signing; the raw
                    // pointer events then draw the strokes.
                    child: RawGestureDetector(
                      behavior: HitTestBehavior.opaque,
                      gestures: <Type, GestureRecognizerFactory>{
                        EagerGestureRecognizer:
                            GestureRecognizerFactoryWithHandlers<
                              EagerGestureRecognizer
                            >(EagerGestureRecognizer.new, (_) {}),
                      },
                      child: Listener(
                        behavior: HitTestBehavior.opaque,
                        onPointerDown: (event) =>
                            controller._begin(event.localPosition),
                        onPointerMove: (event) =>
                            controller._extend(event.localPosition),
                        child: Stack(
                          children: [
                            Positioned(
                              left: 20,
                              right: 20,
                              bottom: 36,
                              child: Container(
                                height: 1,
                                color: AppColors.border,
                              ),
                            ),
                            if (controller.strokes.isEmpty)
                              Center(
                                child: Text(
                                  placeholder,
                                  style: Theme.of(context).textTheme.bodyLarge
                                      ?.copyWith(color: AppColors.textMuted),
                                ),
                              ),
                            Positioned.fill(
                              child: CustomPaint(
                                painter: _SignaturePainter(
                                  controller.strokes,
                                  AppColors.textPrimary,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                  Positioned(
                    top: 4,
                    right: 4,
                    child: IconButton(
                      tooltip: 'Clear signature',
                      onPressed: controller.strokes.isEmpty
                          ? null
                          : controller.clear,
                      icon: const Icon(Icons.refresh_rounded),
                    ),
                  ),
                ],
              ),
            );
          },
        ),
      ),
    );
  }
}

class _SignaturePainter extends CustomPainter {
  _SignaturePainter(this.strokes, this.color);

  final List<List<Offset>> strokes;
  final Color color;

  static void paintStrokes(
    Canvas canvas,
    List<List<Offset>> strokes,
    Color color,
  ) {
    final paint = Paint()
      ..color = color
      ..strokeWidth = 2.6
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round
      ..style = PaintingStyle.stroke;
    for (final stroke in strokes) {
      if (stroke.length == 1) {
        canvas.drawCircle(stroke.first, 1.3, paint..style = PaintingStyle.fill);
        paint.style = PaintingStyle.stroke;
        continue;
      }
      final path = Path()..moveTo(stroke.first.dx, stroke.first.dy);
      for (var i = 1; i < stroke.length; i++) {
        path.lineTo(stroke[i].dx, stroke[i].dy);
      }
      canvas.drawPath(path, paint);
    }
  }

  @override
  void paint(Canvas canvas, Size size) => paintStrokes(canvas, strokes, color);

  @override
  bool shouldRepaint(covariant _SignaturePainter oldDelegate) => true;
}
