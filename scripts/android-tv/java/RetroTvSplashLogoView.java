package com.ambient.tvlauncher;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.util.AttributeSet;
import android.view.View;
import android.view.animation.LinearInterpolator;

/**
 * Draws the Ambient TV retro logo with a yellow sun dot arcing left-to-right
 * behind the horizon hills, cloud, and TV frame while WebView loads.
 */
public class RetroTvSplashLogoView extends View {
    private static final float VB_LEFT = 90f;
    private static final float VB_TOP = 78f;
    private static final float VB_SIZE = 350f;

    private final Paint fillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint strokePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint skyPaint = new Paint(Paint.ANTI_ALIAS_FLAG);

    private final Path topPath = new Path();
    private final Path sidePath = new Path();
    private final Path frontBezelPath = new Path();
    private final Path backHillPath = new Path();
    private final Path frontHillPath = new Path();
    private final RectF screenRect = new RectF(146f, 246f, 336f, 382f);
    private final RectF cloudRect = new RectF(196f, 273f, 244f, 285f);
    private final RectF baseRect = new RectF(240f, 194f, 284f, 206f);

    private float sunProgress = 0.22f;
    private ValueAnimator animator;

    public RetroTvSplashLogoView(Context context) {
        super(context);
        init();
    }

    public RetroTvSplashLogoView(Context context, AttributeSet attrs) {
        super(context, attrs);
        init();
    }

    public RetroTvSplashLogoView(Context context, AttributeSet attrs, int defStyleAttr) {
        super(context, attrs, defStyleAttr);
        init();
    }

    private void init() {
        fillPaint.setStyle(Paint.Style.FILL);
        strokePaint.setStyle(Paint.Style.STROKE);
        strokePaint.setStrokeWidth(9f);
        strokePaint.setStrokeCap(Paint.Cap.ROUND);
        strokePaint.setColor(0xFF4A5A7A);

        skyPaint.setStyle(Paint.Style.FILL);
        skyPaint.setShader(new LinearGradient(
            146f, 246f, 146f, 382f,
            new int[] { 0xFFF6B58A, 0xFFE0809A, 0xFF8A6BB5 },
            new float[] { 0.0f, 0.55f, 1.0f },
            Shader.TileMode.CLAMP
        ));

        topPath.moveTo(116f, 222f);
        topPath.lineTo(170f, 190f);
        topPath.lineTo(414f, 190f);
        topPath.lineTo(362f, 222f);
        topPath.close();

        sidePath.moveTo(362f, 222f);
        sidePath.lineTo(414f, 190f);
        sidePath.lineTo(414f, 366f);
        sidePath.lineTo(362f, 406f);
        sidePath.close();

        // Front TV frame with hollow screen window (EVEN_ODD) so the yellow sun stays behind the TV bezel too
        frontBezelPath.setFillType(Path.FillType.EVEN_ODD);
        frontBezelPath.addRect(116f, 222f, 362f, 406f, Path.Direction.CW);
        frontBezelPath.addRect(screenRect, Path.Direction.CCW);

        backHillPath.moveTo(146f, 338f);
        backHillPath.quadTo(190f, 299f, 236f, 329f);
        backHillPath.quadTo(282f, 359f, 336f, 317f);
        backHillPath.lineTo(336f, 382f);
        backHillPath.lineTo(146f, 382f);
        backHillPath.close();

        frontHillPath.moveTo(146f, 360f);
        frontHillPath.quadTo(196f, 331f, 246f, 355f);
        frontHillPath.quadTo(296f, 379f, 336f, 349f);
        frontHillPath.lineTo(336f, 382f);
        frontHillPath.lineTo(146f, 382f);
        frontHillPath.close();
    }

    private void startSunAnimation() {
        if (animator != null) return;
        animator = ValueAnimator.ofFloat(0f, 1f);
        animator.setDuration(2600L);
        animator.setRepeatCount(ValueAnimator.INFINITE);
        animator.setRepeatMode(ValueAnimator.RESTART);
        animator.setInterpolator(new LinearInterpolator());
        animator.addUpdateListener(anim -> {
            sunProgress = (Float) anim.getAnimatedValue();
            invalidate();
        });
        animator.start();
    }

    private void stopSunAnimation() {
        if (animator != null) {
            animator.cancel();
            animator = null;
        }
    }

    @Override
    protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        if (getVisibility() == VISIBLE) {
            startSunAnimation();
        }
    }

    @Override
    protected void onDetachedFromWindow() {
        stopSunAnimation();
        super.onDetachedFromWindow();
    }

    @Override
    protected void onVisibilityChanged(View changedView, int visibility) {
        super.onVisibilityChanged(changedView, visibility);
        if (visibility == VISIBLE && isAttachedToWindow()) {
            startSunAnimation();
        } else {
            stopSunAnimation();
        }
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        int w = getWidth();
        int h = getHeight();
        if (w <= 0 || h <= 0) return;

        float scale = Math.min(w, h) / VB_SIZE;
        float offsetX = (w - VB_SIZE * scale) * 0.5f;
        float offsetY = (h - VB_SIZE * scale) * 0.5f;

        canvas.save();
        canvas.translate(offsetX, offsetY);
        canvas.scale(scale, scale);
        canvas.translate(-VB_LEFT, -VB_TOP);

        // 1. Sunset sky layer inside the TV screen
        canvas.drawRect(screenRect, skyPaint);

        // 2. Yellow sun dot moving left-to-right in a rising/setting arc behind hills, cloud, and TV frame
        canvas.save();
        canvas.clipRect(screenRect);
        float sunX = 132f + 218f * sunProgress;
        float arc = (float) Math.sin(sunProgress * Math.PI);
        float sunY = 356f - 82f * arc;
        fillPaint.setColor(0xFFFDE047);
        canvas.drawCircle(sunX, sunY, 17f, fillPaint);

        // 3. Cloud & horizon hills layered in front of the sun
        fillPaint.setColor(0x8CFDE7C8);
        canvas.drawRoundRect(cloudRect, 6f, 6f, fillPaint);

        fillPaint.setColor(0xFF6A5A9E);
        canvas.drawPath(backHillPath, fillPaint);

        fillPaint.setColor(0xFF33295C);
        canvas.drawPath(frontHillPath, fillPaint);
        canvas.restore();

        // 4. Retro TV outer housing & frame in front of the clipped screen edges
        fillPaint.setColor(0xFF8A9CC2);
        canvas.drawPath(topPath, fillPaint);

        fillPaint.setColor(0xFF34415C);
        canvas.drawPath(sidePath, fillPaint);

        fillPaint.setColor(0xFF4A5A7A);
        canvas.drawPath(frontBezelPath, fillPaint);

        // 5. Antennas & base
        canvas.drawLine(248f, 200f, 194f, 102f, strokePaint);
        canvas.drawLine(276f, 200f, 330f, 102f, strokePaint);
        fillPaint.setColor(0xFF5F7096);
        canvas.drawOval(baseRect, fillPaint);

        canvas.restore();
    }
}
