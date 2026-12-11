package com.example.ui.theme

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.example.R

private val Crane = Color(0xFFF5B400)
private val Steel = Color(0xFF5B6472)
private val Ground = Color(0xFF8A94A6)
private val Brick = Color(0xFFE07A3F)
private val Roof = Color(0xFF00881C)

/**
 * The website's loading picture (web/loading.svg), drawn the same way: a crane lowers bricks, a house rises row by row
 * beside an NHA logo signboard, then the roof goes on. Drawn on a 120 x 80 grid; [text] is read by TalkBack.
 */
@Composable
fun LoadingPicture(text: String, modifier: Modifier = Modifier) {
    val logo = painterResource(R.drawable.ic_nha_logo)
    val loop = rememberInfiniteTransition(label = "loading")
    val t by loop.animateFloat(0f, 1f, infiniteRepeatable(tween(3200, easing = LinearEasing)), label = "house")
    val drop by loop.animateFloat(0f, 14f, infiniteRepeatable(tween(800, easing = FastOutSlowInEasing), RepeatMode.Reverse), label = "hook")
    // A row shows from its start until the house clears at the end of the loop (the SVG's r1, r2, r3 and roof keyframes).
    fun shown(from: Float) = when { t < from -> 0f; t <= 0.94f -> 1f; else -> (1f - t) / 0.06f }

    Canvas(modifier.size(150.dp, 100.dp).semantics { contentDescription = text }) {
        val k = size.width / 120f
        scale(k, Offset.Zero) {
            box(0f, 72f, 120f, 3f, Ground)
            val lattice = Stroke(1.6f, join = StrokeJoin.Round)
            drawPath(Path().apply {
                moveTo(18f, 72f); lineTo(18f, 12f); moveTo(24f, 72f); lineTo(24f, 12f)
                moveTo(18f, 72f); var y = 72f; var right = true
                while (y > 16f) { y -= 8f; lineTo(if (right) 24f else 18f, y); right = !right }
                moveTo(21f, 3f); lineTo(10f, 12f); moveTo(21f, 3f); lineTo(104f, 12f)
                moveTo(18f, 12f); lineTo(21f, 3f); lineTo(24f, 12f)
            }, Crane, style = lattice)
            box(8f, 11f, 98f, 3f, Crane)
            box(6f, 14f, 11f, 7f, Steel)
            box(73f, 13f, 7f, 3f, Steel)
            // The NHA logo signboard.
            box(38f, 55f, 2f, 17f, Ground); box(44f, 55f, 2f, 17f, Ground)
            drawCircle(Color.White, 14.5f, Offset(42f, 42f))
        }
        // The logo outside the scale, so the vector is drawn sharp at its real size.
        translate(29f * k, 29f * k) { with(logo) { draw(Size(26f * k, 26f * k)) } }
        scale(k, Offset.Zero) {
            // The hook and its brick, its cable hidden above the jib.
            clipRect(top = 15f) {
                translate(0f, drop) {
                    drawLine(Ground, Offset(76.5f, 0f), Offset(76.5f, 27f), 1f)
                    drawRect(Steel, Offset(74f, 27f), Size(5f, 2f))
                    box(70f, 29f, 13f, 6f, Brick)
                }
            }
            shown(0.13f).let { a -> box(58f, 65f, 17.5f, 7f, Brick, a); box(76.5f, 65f, 17.5f, 7f, Brick, a) }
            shown(0.38f).let { a -> box(58f, 57f, 8f, 7f, Brick, a); box(67f, 57f, 18f, 7f, Brick, a); box(86f, 57f, 8f, 7f, Brick, a) }
            shown(0.63f).let { a -> box(58f, 49f, 17.5f, 7f, Brick, a); box(76.5f, 49f, 17.5f, 7f, Brick, a) }
            drawPath(Path().apply { moveTo(54f, 48f); lineTo(76f, 34f); lineTo(98f, 48f); close() }, Roof, alpha = shown(0.88f))
        }
    }
}

/** The small loading mark where the picture does not fit (buttons, rows): the NHA logo turning; the text beside it says what loads. */
@Composable
fun LoadingLogo(size: Dp = 20.dp, modifier: Modifier = Modifier) {
    val turn by rememberInfiniteTransition(label = "logo").animateFloat(0f, 360f, infiniteRepeatable(tween(1200, easing = LinearEasing)), label = "turn")
    Image(painterResource(R.drawable.ic_nha_logo), contentDescription = null, modifier = modifier.size(size).rotate(turn))
}

private fun DrawScope.box(x: Float, y: Float, w: Float, h: Float, c: Color, a: Float = 1f) =
    drawRoundRect(c, Offset(x, y), Size(w, h), CornerRadius(1f), alpha = a)
