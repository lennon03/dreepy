package app.dreepy.player.ui.sound

import app.dreepy.core.CurveParams

/** The field of `CurveParams` that a `ParamSpec.key` names. */
fun paramValue(p: CurveParams, key: String): Double? = when (key) {
    "exponent" -> p.exponent
    "offset" -> p.offset
    "out_offset", "outOffset" -> p.outOffset
    "decay" -> p.decay
    "center" -> p.center
    "gamma" -> p.gamma
    "smooth" -> p.smooth
    "threshold" -> p.threshold
    else -> null
}

fun withParam(p: CurveParams?, key: String, v: Double): CurveParams {
    val from = p ?: CurveParams()
    return when (key) {
        "exponent" -> from.copy(exponent = v)
        "offset" -> from.copy(offset = v)
        "out_offset", "outOffset" -> from.copy(outOffset = v)
        "decay" -> from.copy(decay = v)
        "center" -> from.copy(center = v)
        "gamma" -> from.copy(gamma = v)
        "smooth" -> from.copy(smooth = v)
        "threshold" -> from.copy(threshold = v)
        else -> from
    }
}
