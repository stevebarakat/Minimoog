/*
 * SPDX-License-Identifier: LGPL-2.1-or-later
 * Original Csound implementation: Copyright (c) Victor Lazzarini, 2004.
 * C++ adaptation: Dimitri Diakopoulos and MoogLadders contributors.
 * Minimoog C/WASM adaptation by Steve Barakat, present since 2025-09-21:
 * parameter/envelope handling, smoothing, DC blocking, and processing changes.
 * 2026-11-21: restore coefficient constants from the deployed WASM and build
 * as an imported-memory side module; tested against its audio output.
 * 2026-12-27 (Minimoog PR #29): compose base cutoff, normalized contour,
 * and modulation under one WASM cutoff owner. Add release to idle, continuous
 * attack/decay progression, current-value retriggers, and released-note
 * tracking until idle; worklets supply actual sample time for the envelope.
 * Legacy cutoff setters update the base; the active-state override is retired.
 * Ladder coefficient formulas and the sample-processing loop are unchanged.
 * 2026-12-27: normalize ladder coefficients to actual rendering sample rate;
 * preserve reference-rate DC-block and block-smoothing time constants. Add
 * validated atomic setSampleRate initialization; ladder calibration unchanged.
 * Licensing notice clarified 2026-11-21; upstream credits are retained below.
 *
 * This library is free software; you can redistribute it and/or modify it
 * under the terms of the GNU Lesser General Public License as published by
 * the Free Software Foundation; either version 2.1 of the License, or (at
 * your option) any later version.
 *
 * This library is distributed WITHOUT ANY WARRANTY; without even the implied
 * warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU Lesser General Public License for more details.
 *
 * See ../COPYING.LESSER and ../THIRD_PARTY_NOTICES.md.
 */

/*
 *  Huovilainen Moog Ladder Filter Implementation
 *  Based on the work by Antti Huovilainen (2004, 2010)
 *  Original implementation: Victor Lazzarini for CSound5
 *
 *  compilation directive:
 *  Emscripten 4.0.14: bash build.sh
 *  emcc -O3 -sSIDE_MODULE=1 huovilainenFilterKernel.c -o huovilainenFilterKernel.wasm
 */

#include <emscripten.h>
#include <math.h>
#include <float.h>
#include <string.h>

#define WEBAUDIO_FRAME_SIZE 128

static float inputBuffer[WEBAUDIO_FRAME_SIZE];
static float outputBuffer[WEBAUDIO_FRAME_SIZE];

// Huovilainen filter state
static double stage[4];
static double stageTanh[3];
static double delay[6];

// Filter parameters
static double thermal = 0.000025;
static double tune;
static double acr;
static double resQuad;
static float cutoff = 1000.0f;
static float resonance = 0.1f;

// Smooth parameter interpolation to prevent popping
static float targetCutoff = 1000.0f;
static float targetResonance = 0.1f;
static float cutoffSmoothing = 0.1f;
static float resonanceSmoothing = 0.1f;

// DC blocking filter to prevent low-frequency artifacts
static float dcBlockInput = 0.0f;
static float dcBlockOutput = 0.0f;
static float dcBlockCoeff = 0.995f;

static float manualCutoff = 1000.0f;
static float contourValue = 0.0f, segmentFrom = 0.0f;
static double segmentStart = 0.0, currentTime = 0.0;
static float duration = 0.05f, decayTime = 0.5f, sustain = 0.5f;
static float peakRatio = 1.0f;
static int phase = 0, gateOn = 0, controlsEnabled = 0;
static float cutoffKnob = 0.0f, contourKnob = 0.0f;
static float keyOctaves = 0.0f, keyWeight = 0.0f;
static float modSignal = 0.0f, modWheel = 0.0f;
static int modEnabled = 0;
static const float PI = 3.14159265359f;
static float sampleRate = 44100.0f;

void updateFilterCoefficients();
static float bounded(float x, float low, float high) { return fminf(high, fmaxf(low, x)); }
static void composeCutoff() {
    float base = manualCutoff;
    if (controlsEnabled) {
        base = 10.0f * expf(powf((cutoffKnob + 5.0f) / 10.0f, 0.6f) * logf(3200.0f));
        base = bounded(base, 10.0f, 32000.0f);
        float offset = keyOctaves * keyWeight;
        offset *= 1.0f + fabsf(offset) * 0.25f;
        if (fabsf(keyOctaves) > 1.0f) offset *= 1.3f;
        if (offset != 0.0f) {
            float curve = copysignf(powf(fabsf(offset), 0.4f), offset);
            base = bounded(base * powf(2.0f, curve) * (1.0f + fabsf(offset) * 0.4f)
                * (base > 100.0f && base < 8000.0f ? 1.5f : 1.0f), 10.0f, 32000.0f);
        }
    }
    float ratio = controlsEnabled ? (contourKnob > 0.0f ? 1.0f + 8.0f * sqrtf(contourKnob / 10.0f) : 0.0f) : peakRatio;
    float excursion = base * ratio * contourValue;
    float modulation = 0.0f;
    if (modEnabled && modWheel > 0.0f) {
        float coupling = contourKnob > 0.0f ? 0.01f + contourKnob / 10.0f * 19.99f : 1.0f;
        float raw = modSignal * base * 3.0f * (modWheel / 100.0f) * (modWheel / 100.0f) * coupling;
        modulation = bounded(base + raw, 20.0f, 20000.0f) - base;
    }
    float composed = base + excursion + modulation;
    if (isfinite(composed)) targetCutoff = composed;
}
EMSCRIPTEN_KEEPALIVE float* inputBufferPtr() { return inputBuffer; }
EMSCRIPTEN_KEEPALIVE float* outputBufferPtr() { return outputBuffer; }
EMSCRIPTEN_KEEPALIVE void setCutoff(float c) {
    if (isfinite(c) && c > 0.0f) { manualCutoff = c; controlsEnabled = 0; }
    composeCutoff();
    updateFilterCoefficients();
}
EMSCRIPTEN_KEEPALIVE void setResonance(float r) {
    if (isfinite(r)) targetResonance = r;
    updateFilterCoefficients();
}
EMSCRIPTEN_KEEPALIVE void setFilterControls(float knob, float first, float second, float contour) {
    if (isfinite(knob)) cutoffKnob = bounded(knob, -5.0f, 5.0f);
    keyWeight = (isfinite(first) && first != 0.0f ? 1.0f / 3.0f : 0.0f) + (isfinite(second) && second != 0.0f ? 2.0f / 3.0f : 0.0f);
    if (isfinite(contour)) contourKnob = bounded(contour, 0.0f, 10.0f);
    controlsEnabled = 1;
    composeCutoff();
}
EMSCRIPTEN_KEEPALIVE void setKeyboardOctaves(float octaves) {
    if (isfinite(octaves)) keyOctaves = octaves;
    gateOn = 1;
    composeCutoff();
}
EMSCRIPTEN_KEEPALIVE void setFilterModulation(float enabled, float signal, float wheel) {
    modEnabled = enabled != 0.0f && isfinite(enabled);
    modSignal = isfinite(signal) ? bounded(signal, -1.0f, 1.0f) : 0.0f;
    modWheel = isfinite(wheel) ? bounded(wheel, 0.0f, 100.0f) : 0.0f;
    composeCutoff();
}
EMSCRIPTEN_KEEPALIVE void setEnvelopeActive(int active) { (void)active; }
EMSCRIPTEN_KEEPALIVE void setEnvelopeCutoff(float c) { setCutoff(c); }
EMSCRIPTEN_KEEPALIVE void setEnvelopeDecayTime(float seconds) { if (isfinite(seconds)) decayTime = fmaxf(0.000001f, seconds); }
EMSCRIPTEN_KEEPALIVE void setEnvelopeSustainLevel(float value) { if (isfinite(value)) sustain = bounded(value, 0.0f, 1.0f); }
EMSCRIPTEN_KEEPALIVE void setEnvelopeAttack(float start, float peak, float seconds) {
    if (!isfinite(start) || start <= 0 || !isfinite(peak) || !isfinite(seconds)) return;
    manualCutoff = start;
    peakRatio = fmaxf(0.0f, 2.0f * peak / start - 1.0f);
    segmentFrom = contourValue;
    segmentStart = currentTime;
    duration = fmaxf(0.000001f, seconds);
    phase = 1;
    gateOn = 1;
    composeCutoff();
}
EMSCRIPTEN_KEEPALIVE void setEnvelopeRelease(float target, float seconds) {
    if (!isfinite(target) || target <= 0 || !isfinite(seconds)) return;
    manualCutoff = target;
    segmentFrom = contourValue;
    segmentStart = currentTime;
    duration = fmaxf(0.000001f, seconds);
    phase = 4;
    gateOn = 0;
    composeCutoff();
}
EMSCRIPTEN_KEEPALIVE void updateEnvelope(double time) {
    if (!isfinite(time)) return;
    currentTime = time;
    while (phase == 1 || phase == 2 || phase == 4) {
        double elapsed = fmax(0.0, time - segmentStart);
        float endpoint = phase == 1 ? 1.0f : phase == 2 ? sustain : 0.0f;
        if (elapsed < duration) {
            contourValue = segmentFrom + (endpoint - segmentFrom) * (float)(elapsed / duration);
            break;
        }
        contourValue = endpoint;
        segmentStart += duration;
        if (phase == 1) { phase = 2; segmentFrom = 1.0f; duration = decayTime; }
        else if (phase == 2) { phase = 3; break; }
        else { phase = 0; if (!gateOn) keyOctaves = 0.0f; break; }
    }
    composeCutoff();
}
EMSCRIPTEN_KEEPALIVE float getContourValue() { return contourValue; }
EMSCRIPTEN_KEEPALIVE float getEffectiveCutoff() { return targetCutoff; }
EMSCRIPTEN_KEEPALIVE int getEnvelopePhase() { return phase; }

// Update filter coefficients based on current cutoff and resonance
static int coefficientsForRate(float rate, double* nextTune, double* nextAcr, double* nextResQuad) {
    double fc = cutoff / rate;

    // Clamp fc to prevent filter instability at high frequencies
    // Keep it well below Nyquist (0.5) to maintain stability
    // Retain the deployed module's tuning, rather than changing its sound.
    fc = fmin(fc, 0.48);

    double f = fc * 0.5; // oversampled
    double fc2 = fc * fc;
    double fc3 = fc * fc * fc;

    double fcr = 1.2 * fc3 + 0.3 * fc2 - 0.4 * fc + 0.9988;
    *nextAcr = -2.5 * fc2 + 1.2 * fc + 0.9968;

    *nextTune = (1.0 - exp(-((2 * PI) * f * fcr))) / thermal;

    *nextResQuad = 2.0 * resonance * *nextAcr;
    return isfinite(*nextTune) && isfinite(*nextAcr) && isfinite(*nextResQuad);
}

void updateFilterCoefficients() {
    double nextTune, nextAcr, nextResQuad;
    if (coefficientsForRate(sampleRate, &nextTune, &nextAcr, &nextResQuad)) {
        tune = nextTune; acr = nextAcr; resQuad = nextResQuad;
    }
}

EMSCRIPTEN_KEEPALIVE int setSampleRate(double rate) {
    if (!isfinite(rate) || rate <= 0.0 || rate > FLT_MAX) return 0;
    float nextRate = (float)rate;
    if (!isfinite(nextRate) || nextRate <= 0.0f) return 0;
    float nextDC = nextRate == 44100.0f ? 0.995f : (float)pow((double)0.995f, 44100.0 / nextRate);
    float nextSmoothing = nextRate == 44100.0f ? 0.1f : (float)(1.0 - pow(1.0 - (double)0.1f, 44100.0 / nextRate));
    double nextTune, nextAcr, nextResQuad;
    if (!(nextDC > 0.0f && nextDC < 1.0f && nextSmoothing > 0.0f && nextSmoothing <= 1.0f)
        || !coefficientsForRate(nextRate, &nextTune, &nextAcr, &nextResQuad)) return 0;
    sampleRate = nextRate; dcBlockCoeff = nextDC;
    cutoffSmoothing = resonanceSmoothing = nextSmoothing;
    tune = nextTune; acr = nextAcr; resQuad = nextResQuad;
    return 1;
}
EMSCRIPTEN_KEEPALIVE float getSampleRate() { return sampleRate; }
EMSCRIPTEN_KEEPALIVE float getDCBlockCoefficient() { return dcBlockCoeff; }
EMSCRIPTEN_KEEPALIVE float getParameterSmoothing() { return cutoffSmoothing; }
EMSCRIPTEN_KEEPALIVE float getSmoothedCutoff() { return cutoff; }
EMSCRIPTEN_KEEPALIVE double getTune() { return tune; }
EMSCRIPTEN_KEEPALIVE double getResonanceCoefficient() { return resQuad; }

EMSCRIPTEN_KEEPALIVE
void init() {
    sampleRate = 44100.0f; dcBlockCoeff = 0.995f;
    cutoffSmoothing = resonanceSmoothing = 0.1f;
    // Initialize filter state
    memset(stage, 0, sizeof(stage));
    memset(delay, 0, sizeof(delay));
    memset(stageTanh, 0, sizeof(stageTanh));

    setCutoff(1000.0f);
    setResonance(0.1f);
    manualCutoff = 1000.0f;
    contourValue = segmentFrom = 0.0f;
    segmentStart = currentTime = 0.0;
    duration = 0.05f; decayTime = 0.5f; sustain = 0.5f;
    phase = gateOn = controlsEnabled = modEnabled = 0;
    keyOctaves = keyWeight = modSignal = modWheel = 0.0f;
    peakRatio = 1.0f;

    cutoffSmoothing = 0.1f;
    resonanceSmoothing = 0.1f;
}

// Smooth parameter interpolation to prevent popping
inline float smoothParameter(float current, float target, float smoothing) {
    return current + (target - current) * smoothing;
}

// Enhanced tanh with subtle Minimoog-style character and frequency-dependent enhancement
inline float enhanced_tanh(float x) {
    // Use standard tanh as base
    float basic_tanh = tanh(x);

    // Add subtle analog-style asymmetry for character
    float asymmetry = x > 0 ? 1.0f : 0.98f;

    // Add subtle harmonic enhancement that scales with input level
    float abs_x = fabs(x);
    float input_scale = abs_x / (1.0f + abs_x);

    // Frequency-dependent scaling to reduce artifacts at high frequencies
    // When input level is high (high frequencies), reduce enhancement
    float freq_scale = 1.0f / (1.0f + 2.0f * input_scale);

    // Reduced harmonic enhancement to prevent high-frequency artifacts
    float harmonic_boost = 1.0f + 0.015f * input_scale * freq_scale;

    // Add subtle even harmonic content with frequency scaling
    float even_harmonic = 0.008f * x * input_scale * freq_scale / (1.0f + abs_x);

    // Add subtle 3rd harmonic with frequency scaling
    float third_harmonic = 0.006f * x * input_scale * input_scale * freq_scale;

    // Add subtle intermodulation distortion with frequency scaling
    float intermod = 0.004f * x * input_scale * freq_scale;

    return asymmetry * basic_tanh * harmonic_boost + even_harmonic + third_harmonic + intermod;
}

// Huovilainen Moog ladder filter implementation
EMSCRIPTEN_KEEPALIVE
void filter() {
    // Smooth parameter changes to prevent popping
    cutoff = smoothParameter(cutoff, targetCutoff, cutoffSmoothing);
    resonance = smoothParameter(resonance, targetResonance, resonanceSmoothing);

    // Update coefficients if needed
    updateFilterCoefficients();

    // Process all samples
    for (int i = 0; i < WEBAUDIO_FRAME_SIZE; i++) {
        // Apply DC blocking to prevent low-frequency artifacts
        float input = inputBuffer[i];
        float dcBlockedInput = input - dcBlockInput + dcBlockCoeff * dcBlockOutput;
        dcBlockInput = input;
        dcBlockOutput = dcBlockedInput;

        // Oversample by 2x for better quality
        for (int j = 0; j < 2; j++) {
            float input_sample = dcBlockedInput - resQuad * delay[5];

            // First stage with enhanced saturation for warmth
            delay[0] = stage[0] = delay[0] + tune * (enhanced_tanh(input_sample * thermal) - stageTanh[0]);

            // Second stage
            float stage1_input = stage[0];
            stage[1] = delay[1] + tune * ((stageTanh[0] = enhanced_tanh(stage1_input * thermal)) - stageTanh[1]);
            delay[1] = stage[1];

            // Third stage
            float stage2_input = stage[1];
            stage[2] = delay[2] + tune * ((stageTanh[1] = enhanced_tanh(stage2_input * thermal)) - stageTanh[2]);
            delay[2] = stage[2];

            // Fourth stage
            float stage3_input = stage[2];
            stage[3] = delay[3] + tune * ((stageTanh[2] = enhanced_tanh(stage3_input * thermal)) - enhanced_tanh(delay[3] * thermal));
            delay[3] = stage[3];

            // 0.5 sample delay for phase compensation
            delay[5] = (stage[3] + delay[4]) * 0.5;
            delay[4] = stage[3];
        }

        outputBuffer[i] = (float)delay[5];
    }
}
