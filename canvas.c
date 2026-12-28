// Single-render backend. Render directly into the encoder's planar I420 buffer.
#define _GNU_SOURCE
#include <stdint.h>
#include <string.h>
#include <math.h>
#include <dlfcn.h>
#include <unistd.h>
#include <errno.h>
#include <poll.h>
#include <pthread.h>
#include <sched.h>
#include <fcntl.h>
#include <spawn.h>
#include <sys/wait.h>
#include <x264.h>
#include "build/font.h"
#define STB_TRUETYPE_IMPLEMENTATION
#include "vendor/stb_truetype.h"
#define MINIMP4_IMPLEMENTATION
#include "vendor/minimp4.h"

enum { MAX_SIZE = 160 };
static int frame_width, frame_height, frame_rate;
static x264_t *encoder;
static x264_picture_t picture;
static MP4E_mux_t *mux;
static FILE *output;
static char *target, *temp;
static stbtt_fontinfo font;

static int write_at(int64_t offset, const void *data, size_t size, void *file) {
    return fseeko(file, offset, SEEK_SET) || fwrite(data, 1, size, file) != size;
}

static int init_track(void) {
    MP4E_track_t video = {
        .track_media_kind = e_video, .language = "und",
        .object_type_indication = MP4_OBJECT_TYPE_AVC,
        .time_scale = frame_rate * 1000, .default_duration = 1000,
        .u.v = { .width = frame_width, .height = frame_height }
    };
    if (MP4E_add_track(mux, &video) != 0) return -1;
    x264_nal_t *headers;
    int count;
    if (x264_encoder_headers(encoder, &headers, &count) < 0) return -1;
    for (int i = 0; i < count; ++i) {
        // With Annex B disabled the first four bytes encode the payload length.
        uint8_t *data = headers[i].p_payload + 4;
        int size = headers[i].i_payload - 4;
        if (headers[i].i_type == NAL_SPS && MP4E_set_sps(mux, 0, data, size)) return -1;
        if (headers[i].i_type == NAL_PPS && MP4E_set_pps(mux, 0, data, size)) return -1;
    }
    return 0;
}

static int encode(x264_picture_t *frame) {
    x264_nal_t *nals;
    x264_picture_t result;
    int count;
    int bytes = x264_encoder_encode(encoder, &nals, &count, frame, &result);
    if (bytes <= 0) return bytes;
    return MP4E_put_sample(mux, 0, nals[0].p_payload, bytes, 1000,
        result.b_keyframe ? MP4E_SAMPLE_RANDOM_ACCESS : MP4E_SAMPLE_DEFAULT);
}

int sf_submit(void) {
    // A native still uses a single raw I420 picture, bypassing H.264.
    if (!encoder) {
        for (int p = 0; p < 3; ++p) {
            int step = p == 0 ? 1 : 2;
            size_t bytes = frame_width / step;
            for (int row = 0; row < frame_height / step; ++row) {
                const uint8_t *line = picture.img.plane[p] + row * picture.img.i_stride[p];
                if (fwrite(line, 1, bytes, output) != bytes) return -1;
            }
        }
        return 0;
    }
    int status = encode(&picture);
    picture.i_pts++;
    return status;
}

static int opacity = 255;

// Sequential clips share a pipe and one YUVA420P buffer per active layer.
enum { MAX_SOURCES = 8 };
static struct {
    uint8_t *pixels;
    int width, height;
} sources[MAX_SOURCES];
static int source_count;

void sf_sources(int count) {
    if (count >= 0 && count <= MAX_SOURCES) source_count = count;
}

static int read_pixels(int fd, uint8_t *dest, size_t size) {
    while (size) {
        ssize_t n = read(fd, dest, size);
        if (n < 0 && errno == EINTR) continue;
        // Descriptors inherited from Node can be non-blocking sockets.
        if (n < 0 && errno == EAGAIN) {
            struct pollfd input = {.fd = fd, .events = POLLIN};
            if (poll(&input, 1, -1) < 0 && errno != EINTR) return -1;
            continue;
        }
        if (n <= 0) {
            fprintf(stderr, "Incomplete native media frame. Check source duration and trim.\n");
            return -1;
        }
        dest += n;
        size -= n;
    }
    return 0;
}

// Sample the transformed layer directly into the encoder planes. Clamp the
// four taps at image edges, including half-resolution chroma planes.
static int sample_plane(const uint8_t *src, int width, int height, double x, double y) {
    x = fmin(width - 1, fmax(0, x));
    y = fmin(height - 1, fmax(0, y));
    int i = (int)x, j = (int)y;
    int right = i + 1 < width ? 1 : 0;
    int down = j + 1 < height ? width : 0;
    const uint8_t *pixel = src + j * width + i;
    double tx = x - i, ty = y - j;
    double top = pixel[0] + tx * (pixel[right] - pixel[0]);
    double bottom = pixel[down] + tx * (pixel[down + right] - pixel[down]);
    return (int)(top + ty * (bottom - top) + 0.5);
}

static void transformed_media(const uint8_t *pixels, int x, int y, int width, int height,
                              int radius, double angle, double scale) {
    if (scale == 0 || !opacity) return;
    const uint8_t *alpha = pixels + width * height * 3 / 2;
    double c = cos(angle), s = sin(angle);
    double cx = x + width / 2.0, cy = y + height / 2.0;
    double rx = (fabs(c) * width + fabs(s) * height) * fabs(scale) / 2;
    double ry = (fabs(s) * width + fabs(c) * height) * fabs(scale) / 2;
    for (int p = 0; p < 3; ++p) {
        int step = p == 0 ? 1 : 2;
        int left = fmax(0, floor((cx - rx) / step));
        int top = fmax(0, floor((cy - ry) / step));
        int right = fmin(frame_width / step, ceil((cx + rx) / step));
        int bottom = fmin(frame_height / step, ceil((cy + ry) / step));
        for (int row = top; row < bottom; ++row) {
            uint8_t *line = picture.img.plane[p] + row * picture.img.i_stride[p];
            double dy = ((row + 0.5) * step - cy) / scale;
            for (int col = left; col < right; ++col) {
                double dx = ((col + 0.5) * step - cx) / scale;
                double u = dx * c + dy * s, v = dy * c - dx * s;
                if (fabs(u) >= width / 2 || fabs(v) >= height / 2) continue;
                if (radius) {
                    double du = fmax(0, fabs(u) - width / 2 + radius);
                    double dv = fmax(0, fabs(v) - height / 2 + radius);
                    if (du * du + dv * dv > radius * radius) continue;
                }
                u += width / 2;
                v += height / 2;
                if (u >= width || v >= height) continue;
                int a = (alpha[(int)v * width + (int)u] * opacity + 127) / 255;
                int value = sample_plane(pixels, width / step, height / step,
                                         u / step - 0.5, v / step - 0.5);
                line[col] = (line[col] * (255 - a) + value * a + 127) / 255;
            }
        }
        pixels += width * height / (step * step);
    }
}

int sf_blit(int source, int reuse, int x, int y, int width, int height,
            int radius, int rotation, int scale) {
    if (source < 1 || source > source_count || width <= 0 || height <= 0 ||
        width > 4096 || height > 4096 || width % 2 || height % 2) return -1;
    int index = source - 1;
    size_t area = (size_t)width * height;
    size_t bytes = area * 5 / 2;
    if (sources[index].width != width || sources[index].height != height) {
        if (reuse) return -1;
        free(sources[index].pixels);
        sources[index].pixels = malloc(bytes);
        if (!sources[index].pixels) return -1;
        sources[index].width = width;
        sources[index].height = height;
    }
    uint8_t *pixels = sources[index].pixels;
    if (!reuse && read_pixels(3 + index, pixels, bytes)) return -1;

    if (!opacity) return 0;
    if (rotation || scale != 10000 || radius) {
        transformed_media(pixels, x, y, width, height, radius,
                          rotation * (M_PI / 180000.0), scale / 10000.0);
        return 0;
    }
    if (x <= -width || x >= frame_width || y <= -height || y >= frame_height) return 0;
    const uint8_t *alpha = pixels + area * 3 / 2;
    // Opaque footage can be copied directly. Check the decoded mask since
    // even opaque sources can acquire transparent padding from object-fit.
    uint8_t opaque = opacity;
    if (opacity == 255) {
        for (size_t i = 0; i < area; ++i) opaque &= alpha[i];
    }
    for (int p = 0; p < 3; ++p) {
        int step = p == 0 ? 1 : 2;
        int stride = width / step;
        int dx = x / step, dy = y / step;
        int start = dx < 0 ? -dx : 0;
        int end = frame_width / step - dx;
        if (end > stride) end = stride;
        for (int row = dy < 0 ? -dy : 0; row < height / step && dy + row < frame_height / step; ++row) {
            uint8_t *line = picture.img.plane[p] + (dy + row) * picture.img.i_stride[p];
            const uint8_t *mask = alpha + row * step * width;
            const uint8_t *src = pixels + row * stride;
            if (opaque == 255) {
                memcpy(line + (dx + start), src + start, end - start);
                continue;
            }
            for (int col = start; col < end; ++col) {
                int a = mask[col * step];
                if (p) {
                    int i = col * step;
                    a = (a + mask[i+1] + mask[i+width] + mask[i+width+1] + 2) / 4;
                }
                a = (a * opacity + 127) / 255;
                line[dx + col] = (line[dx + col] * (255-a) + src[col] * a + 127) / 255;
            }
        }
        pixels += area / (step * step);
    }
    return 0;
}

static void drain_svg_jobs(void);

int sf_finish(int success) {
    drain_svg_jobs();
    for (int i = 0; i < source_count; ++i) free(sources[i].pixels);
    while (success && encoder && x264_encoder_delayed_frames(encoder))
        if (encode(NULL)) success = 0;
    if (encoder) x264_encoder_close(encoder);
    if (picture.img.plane[0]) x264_picture_clean(&picture);
    if (mux && MP4E_close(mux)) success = 0;
    if (output && fclose(output)) success = 0;
    if (success && rename(temp, target)) success = 0;
    if (!success && output) unlink(temp);
    free(target);
    free(temp);
    return success ? 0 : -1;
}

int sf_start(const char *path, size_t length, int width, int height, int fps) {
    frame_width = width;
    frame_height = height;
    frame_rate = fps;
    if (!length || length > 4096 || memchr(path, 0, length)) return -1;
    target = strndup(path, length);
    temp = malloc(length + 12);
    if (!target || !temp) return sf_finish(0);
    sprintf(temp, "%s.tmp.XXXXXX", target);
    int fd = mkstemp(temp);
    if (fd < 0) return sf_finish(0);
    output = fdopen(fd, "wb");
    if (!output) {
        close(fd);
        unlink(temp);
        return sf_finish(0);
    }
    if (!stbtt_InitFont(&font, vendor_Geist_ttf, 0)) return sf_finish(0);
    if (length >= 4 && !memcmp(path + length - 4, ".yuv", 4)) {
        if (x264_picture_alloc(&picture, X264_CSP_I420, width, height)) return sf_finish(0);
        return 0;
    }
    x264_param_t config;
    if (x264_param_default_preset(&config, "veryfast", NULL)) return sf_finish(0);
    config.i_log_level = X264_LOG_ERROR;
    config.i_width = frame_width;
    config.i_height = frame_height;
    config.i_csp = X264_CSP_I420;
    config.i_fps_num = frame_rate;
    config.i_fps_den = 1;
    config.b_vfr_input = 0; // Fixed frame spacing needs no pending timing frame.
    // Flat graphics use integer motion vectors. Avoid allocating filtered
    // reference planes for subpixel search and weighted prediction.
    config.analyse.i_subpel_refine = 0;
    config.analyse.i_weighted_pred = X264_WEIGHTP_NONE;
    config.i_threads = 3;
    config.rc.i_lookahead = 0;
    config.i_sync_lookahead = 0;
    config.rc.b_mb_tree = 0;
    config.i_bframe = 0; // DTS = PTS, no composition offset table required
    config.i_keyint_max = frame_rate * 3;
    config.b_annexb = 0;
    config.b_repeat_headers = 0;
    config.rc.i_rc_method = X264_RC_CRF;
    config.rc.f_rf_constant = 18;
    if (width * height > 1920 * 1080) {
        // Share one frame across workers above 1080p. Fixed QP avoids the
        // low-resolution analysis buffers required by CRF and scene cuts.
        config.b_sliced_threads = 1;
        config.i_threads = 6;
        config.i_scenecut_threshold = 0;
        config.rc.i_rc_method = X264_RC_CQP;
        config.rc.i_qp_constant = 14;
    }
    if (x264_picture_alloc(&picture, config.i_csp, frame_width, frame_height)) return sf_finish(0);
    encoder = x264_encoder_open(&config);
    mux = MP4E_open(0, 0, output, write_at);
    if (!encoder || !mux || init_track()) return sf_finish(0);
    return 0;
}

static void yuv(uint32_t color, int planes[3]) {
    int r = color >> 16, g = (color >> 8) & 255, b = color & 255;
    planes[0] = 16 + ((66*r + 129*g + 25*b + 128) >> 8);
    planes[1] = 128 + ((-38*r - 74*g + 112*b + 128) >> 8);
    planes[2] = 128 + ((112*r - 94*g - 18*b + 128) >> 8);
}

// Optional system SVG renderer. Render only the affected region into a
// premultiplied ARGB32 surface. The direct timeline path never loads it.
typedef struct { double x, y, width, height; } Viewport;
static struct {
    void *(*load)(const uint8_t *, size_t, void **);
    int (*render)(void *, void *, const Viewport *, void **);
    void (*unref)(void *);
    void *(*surface)(uint8_t *, int, int, int, int);
    void *(*create)(void *);
    int (*status)(void *);
    void (*destroy)(void *);
    void (*flush)(void *);
    void (*release)(void *);
} svg;

static int init_svg(void) {
    if (svg.render) return 0;
    void *lib = dlopen("librsvg-2.so.2", RTLD_NOW | RTLD_LOCAL);
    if (!lib) return -1;
    svg.load = dlsym(lib, "rsvg_handle_new_from_data");
    svg.unref = dlsym(lib, "g_object_unref");
    svg.surface = dlsym(lib, "cairo_image_surface_create_for_data");
    svg.create = dlsym(lib, "cairo_create");
    svg.status = dlsym(lib, "cairo_status");
    svg.destroy = dlsym(lib, "cairo_destroy");
    svg.flush = dlsym(lib, "cairo_surface_flush");
    svg.release = dlsym(lib, "cairo_surface_destroy");
    if (!svg.load || !svg.unref || !svg.surface || !svg.create || !svg.status ||
        !svg.destroy || !svg.flush || !svg.release) return -1;
    svg.render = dlsym(lib, "rsvg_handle_render_document");
    return svg.render ? 0 : -1;
}

// Convert premultiplied channels directly. Average chroma and coverage
// across the four pixels sharing each I420 chroma sample.
static void blend_svg(const uint8_t *data, int x, int y, int width, int height) {
    for (int row = 0; row < height; row += 2) {
        for (int col = 0; col < width; col += 2) {
            int red = 0, green = 0, blue = 0, alpha = 0;
            for (int j = 0; j < 2; ++j) {
                const uint8_t *pixel = data + ((row+j) * width + col) * 4;
                uint8_t *line = picture.img.plane[0] + (y+row+j) * picture.img.i_stride[0];
                for (int i = 0; i < 2; ++i, pixel += 4) {
                    if (!pixel[3]) continue;
                    int r = pixel[2], g = pixel[1], b = pixel[0], a = pixel[3];
                    red += r;
                    green += g;
                    blue += b;
                    alpha += a;
                    int luma = (66*r + 129*g + 25*b + 128) >> 8;
                    uint8_t *dest = line + x + col + i;
                    *dest = luma + ((255-a) * *dest + a * 16 + 127) / 255;
                }
            }
            if (!alpha) continue;
            int uv[2] = { -38*red - 74*green + 112*blue, 112*red - 94*green - 18*blue };
            for (int p = 1; p <= 2; ++p) {
                uint8_t *dest = picture.img.plane[p] + (y+row)/2 * picture.img.i_stride[p] + (x+col)/2;
                *dest = ((uv[p-1] + 512) >> 10) + ((1020-alpha) * *dest + alpha * 128 + 510) / 1020;
            }
        }
    }
}

static int raster_svg(const uint8_t *xml, size_t length, int width, int height, uint8_t *data) {
    void *handle = svg.load(xml, length, NULL);
    if (!handle) return -1;
    void *surface = svg.surface(data, 0, width, height, width * 4);
    void *context = svg.create(surface);
    Viewport viewport = {0, 0, width, height};
    int ok = svg.render(handle, context, &viewport, NULL) && !svg.status(context);
    svg.destroy(context);
    svg.flush(surface);
    svg.release(surface);
    svg.unref(handle);
    return ok ? 0 : -1;
}

// One reusable surface per worker. Only the calling thread touches picture.
// Each worker owns its librsvg handle and Cairo context for a single draw.
enum { SVG_SLOTS = 6 };
typedef struct {
    pthread_t thread;
    pthread_cond_t changed;
    int started, pending, stop, status;
    uint8_t *xml, *pixels;
    size_t length, capacity;
    int width, height;
} SvgJob;
static SvgJob jobs[SVG_SLOTS];
static pthread_mutex_t svg_lock = PTHREAD_MUTEX_INITIALIZER;
static int svg_slots;

uint64_t sf_svg_depth(void) {
    if (!svg_slots) {
        cpu_set_t available;
        long cpus = sched_getaffinity(0, sizeof(available), &available) == 0
            ? CPU_COUNT(&available) : sysconf(_SC_NPROCESSORS_ONLN);
        svg_slots = cpus > 0 && cpus < SVG_SLOTS ? cpus : SVG_SLOTS;
    }
    return svg_slots > 1 ? svg_slots : 0;
}

static void *draw_svg_jobs(void *arg) {
    SvgJob *job = arg;
    pthread_mutex_lock(&svg_lock);
    for (;;) {
        while (!job->pending && !job->stop) pthread_cond_wait(&job->changed, &svg_lock);
        if (job->stop) break;
        pthread_mutex_unlock(&svg_lock);

        memset(job->pixels, 0, (size_t)job->width * job->height * 4);
        int status = raster_svg(job->xml, job->length, job->width, job->height, job->pixels);

        pthread_mutex_lock(&svg_lock);
        job->status = status;
        job->pending = 0;
        pthread_cond_signal(&job->changed);
    }
    pthread_mutex_unlock(&svg_lock);
    return NULL;
}

static void drain_svg_jobs(void) {
    for (int i = 0; i < SVG_SLOTS; ++i) {
        SvgJob *job = &jobs[i];
        if (!job->started) continue;
        pthread_mutex_lock(&svg_lock);
        job->stop = 1;
        pthread_cond_signal(&job->changed);
        pthread_mutex_unlock(&svg_lock);
        pthread_join(job->thread, NULL);
        pthread_cond_destroy(&job->changed);
        free(job->xml);
        free(job->pixels);
    }
}

void sf_prepare_svg(uint64_t index, const uint8_t *xml, size_t length, int width, int height) {
    // Cap each surface at 8 MiB. Draw small layers and oversized inputs inline.
    if (width <= 0 || width > frame_width || height <= 0 || height > frame_height ||
        width * height < 512 * 512 || width * height > 2048 * 1024 ||
        length > 1024 * 1024 || init_svg()) return;
    SvgJob *job = &jobs[index % svg_slots];
    if (!job->started) {
        if (pthread_cond_init(&job->changed, NULL)) return;
        if (pthread_create(&job->thread, NULL, draw_svg_jobs, job)) {
            pthread_cond_destroy(&job->changed);
            return;
        }
        job->started = 1;
    }

    // The previous frame in this slot has already been composited.
    size_t bytes = (size_t)width * height * 4;
    if (bytes > job->capacity) {
        uint8_t *pixels = realloc(job->pixels, bytes);
        if (!pixels) return;
        job->pixels = pixels;
        job->capacity = bytes;
    }
    job->xml = malloc(length);
    if (!job->xml) return;
    memcpy(job->xml, xml, length);
    job->length = length;
    job->width = width;
    job->height = height;
    pthread_mutex_lock(&svg_lock);
    job->pending = 1;
    pthread_cond_signal(&job->changed);
    pthread_mutex_unlock(&svg_lock);
}

int sf_svg(uint64_t index, const uint8_t *xml, size_t length, int x, int y, int width, int height) {
    if (x < 0 || y < 0 || width <= 0 || height <= 0 || (x|y|width|height) & 1 ||
        x + width > frame_width || y + height > frame_height) return -1;
    if (init_svg()) {
        fprintf(stderr, "Install librsvg 2.46+ for native vectors or retry without --native.\n");
        return -1;
    }
    SvgJob *job = &jobs[index % svg_slots];
    if (job->xml) {
        pthread_mutex_lock(&svg_lock);
        while (job->pending) pthread_cond_wait(&job->changed, &svg_lock);
        pthread_mutex_unlock(&svg_lock);
        free(job->xml);
        job->xml = NULL;
        if (job->status) return -1;
        blend_svg(job->pixels, x, y, width, height);
        return 0;
    }
    uint8_t *data = calloc((size_t)width * height, 4);
    if (!data) return -1;
    int status = raster_svg(xml, length, width, height, data);
    if (!status) blend_svg(data, x, y, width, height);
    free(data);
    return status;
}

void sf_opacity(int alpha) {
    opacity = alpha;
}

void sf_rect(int x, int y, int width, int height, uint32_t color) {
    int right = x + width, bottom = y + height;
    if (right > frame_width) right = frame_width;
    if (bottom > frame_height) bottom = frame_height;
    if (x < 0) x = 0;
    if (y < 0) y = 0;
    if (right <= x || bottom <= y) return;
    int planes[3];
    yuv(color, planes);
    for (int p = 0; p < 3; ++p) {
        int shift = p != 0;
        for (int row = y >> shift; row < (bottom >> shift); ++row) {
            uint8_t *line = picture.img.plane[p] + row * picture.img.i_stride[p];
            if (opacity == 255) {
                memset(line + (x >> shift), planes[p], (right >> shift) - (x >> shift));
            } else {
                for (int i = x >> shift; i < (right >> shift); ++i) {
                    line[i] = (line[i] * (255-opacity) + planes[p] * opacity + 127) / 255;
                }
            }
        }
    }
}

// Two-stop gradients are affine in YUV as well as RGB. Build a horizontal
// ramp once per plane, or blend one constant per row for vertical ramps.
static uint8_t ramp(int first, int last, int pos, int length) {
    int weight = 2 * pos + 1;
    return (first * (2 * length - weight) + last * weight + length) / (2 * length);
}

void sf_panel(int x, int y, int width, int height, uint32_t color, uint32_t end_color,
              int axis, int radius, int rotation) {
    int left = x < 0 ? 0 : x, top = y < 0 ? 0 : y;
    int right = x + width, bottom = y + height;
    if (right > frame_width) right = frame_width;
    if (bottom > frame_height) bottom = frame_height;
    if (left >= right || top >= bottom) return;

    int first[3], last[3];
    yuv(color, first);
    yuv(end_color, last);
    // Project pixel centers onto the CSS gradient line. The projection
    // varies linearly across each scanline, including for cropped boxes.
    double theta = rotation * (M_PI / 180000.0);
    double dx = sin(theta), dy_axis = -cos(theta);
    double length = width * fabs(dx) + height * fabs(dy_axis);
    uint8_t gradient[4096];
    for (int p = 0; p < 3; ++p) {
        int step = p == 0 ? 1 : 2;
        if (axis == 1) {
            for (int i = left / step; i < right / step; ++i)
                gradient[i] = ramp(first[p], last[p], i * step - x, width);
        }
        for (int row = top / step; row < bottom / step; ++row) {
            int dy = row * step - y;
            int inset = 0;
            if (radius) {
                double d = fabs(dy + 0.5 - height / 2.0) - (height / 2.0 - radius);
                if (d > 0) inset = radius - (int)(sqrt(fmax(0, (double)radius * radius - d*d)) + 0.5);
            }
            int start = (left > x + inset ? left : x + inset) / step;
            int stop = (right < x + width - inset ? right : x + width - inset) / step;
            if (start >= stop) continue;
            uint8_t *line = picture.img.plane[p] + row * picture.img.i_stride[p];
            if (axis == 3) {
                double slope = (last[p] - first[p]) / length;
                double origin = (first[p] + last[p]) / 2.0 + 0.5 + slope *
                    ((step * 0.5 - x - width / 2.0) * dx + (dy + step * 0.5 - height / 2.0) * dy_axis);
                double delta = slope * dx * step;
                for (int i = start; i < stop; ++i) {
                    int sample = (int)(origin + delta * i);
                    line[i] = opacity == 255 ? sample : (line[i] * (255-opacity) + sample * opacity + 127) / 255;
                }
                continue;
            }
            int value = axis == 2 ? ramp(first[p], last[p], dy, height) : first[p];
            if (opacity == 255) {
                if (axis == 1) memcpy(line + start, gradient + start, stop - start);
                else memset(line + start, value, stop - start);
            } else {
                for (int i = start; i < stop; ++i) {
                    int sample = axis == 1 ? gradient[i] : value;
                    line[i] = (line[i] * (255-opacity) + sample * opacity + 127) / 255;
                }
            }
        }
    }
}

typedef struct {
    uint8_t *alpha;
    int w, h, x, y;
    float advance;
} Glyph;

// Cache only glyphs actually used, across all frames in this process.
static Glyph cache[MAX_SIZE + 1][128];
static Glyph *glyph(unsigned char c, int size) {
    Glyph *g = &cache[size][c];
    if (!g->advance) {
        float scale = stbtt_ScaleForMappingEmToPixels(&font, size);
        int advance;
        stbtt_GetCodepointHMetrics(&font, c, &advance, NULL);
        g->advance = scale * advance - size * 0.035f;
        g->alpha = stbtt_GetCodepointBitmap(&font, scale, scale, c,
                                            &g->w, &g->h, &g->x, &g->y);
    }
    return g;
}

static void stamp(Glyph *g, int x, int y, int planes[3]) {
    if (!g->alpha) return;
    for (int row = 0; row < g->h; ++row) {
        int py = y + row + g->y;
        if (py < 0 || py >= frame_height) continue;
        for (int col = 0; col < g->w; ++col) {
            int px = x + col + g->x;
            int a = (g->alpha[row * g->w + col] * opacity + 127) / 255;
            if (!a || px < 0 || px >= frame_width) continue;
            for (int p = 0; p < 3; ++p) {
                int shift = p != 0;
                uint8_t *dest = picture.img.plane[p] + (py >> shift) * picture.img.i_stride[p] + (px >> shift);
                *dest = (*dest * (255-a) + planes[p] * a + 127) / 255;
            }
        }
    }
}

void sf_text(const unsigned char *text, size_t length, int x, int y, int size,
             uint32_t color, int align, int max_width) {
    if (size < 1 || size > MAX_SIZE) return;
    float width = 0;
    for (size_t i = 0; i < length; ++i) {
        if (text[i] < 32 || text[i] > 126) return;
        width += glyph(text[i], size)->advance;
    }
    if (width > max_width && size > 1) {
        int smaller = (int)(size * max_width / width);
        sf_text(text, length, x, y, smaller < 1 ? 1 : smaller, color, align, max_width);
        return;
    }
    int planes[3];
    yuv(color, planes);
    float pen = x;
    if (align == 1) pen -= width;
    if (align == 2) pen -= width / 2;
    for (size_t i = 0; i < length; ++i) {
        Glyph *g = glyph(text[i], size);
        stamp(g, (int)(pen + 0.5f), y, planes);
        pen += g->advance;
    }
}

// Keep the anonymous plan on disk so Node can exit before x264 allocates
// its frame buffers. An empty file means the timeline adapter rendered directly.
static int collect_plan(int fd, char *script, char *args) {
    char descriptor[16];
    snprintf(descriptor, sizeof(descriptor), "%d", fd);
    // Prefer frequent young-generation collections over retaining old React trees.
    char *argv[] = {"node", "--optimize-for-size", "--max-semi-space-size=2",
                    script, args, descriptor, NULL};
    extern char **environ;
    pid_t child;
    if (posix_spawnp(&child, "node", NULL, NULL, argv, environ)) return -1;
    int status;
    while (waitpid(child, &status, 0) < 0)
        if (errno != EINTR) return -1;
    // Reserve -1 for bridge setup errors and encode child failures below it.
    if (!WIFEXITED(status)) return -2;
    if (WEXITSTATUS(status)) return -1 - WEXITSTATUS(status);
    if (lseek(fd, 0, SEEK_END) == 0) return 0;
    if (lseek(fd, 0, SEEK_SET) < 0) return -1;
    uint32_t count;
    if (read(fd, &count, sizeof(count)) != sizeof(count) || !count || count > 18000) return -1;
    if (dup2(fd, STDIN_FILENO) < 0) return -1;
    return (int)count;
}

static int open_plan(void) {
    const char *dir = getenv("TMPDIR");
    if (!dir || !*dir) dir = getenv("TMP");
    if (!dir || !*dir) dir = getenv("TEMP");
    if (!dir || !*dir) dir = "/tmp";
    char path[4096];
    int length = snprintf(path, sizeof(path), "%s/bloodmotion-XXXXXX", dir);
    if (length < 0 || (size_t)length >= sizeof(path)) return -1;
    int fd = mkstemp(path);
    if (fd < 0) return -1;
    if (unlink(path)) {
        close(fd);
        return -1;
    }
    if (fd >= 3) return fd;
    // Keep the inherited descriptor separate from the child's standard streams.
    int copy = fcntl(fd, F_DUPFD, 3);
    close(fd);
    return copy;
}

int sf_bridge(const char *json, size_t length, int native_render) {
    char script[4096];
    ssize_t n = readlink("/proc/self/exe", script, sizeof(script) - 1);
    if (n < 0) return -1;
    script[n] = 0;
    char *base = strrchr(script, '/');
    const char suffix[] = "/bridge/cli.mjs";
    if (!base || (size_t)(base - script) + sizeof(suffix) > sizeof(script)) return -1;
    memcpy(base, suffix, sizeof(suffix));
    if (access(script, R_OK)) return -1;
    char *args = strndup(json, length);
    if (!args) return -1;
    int result = -1;
    if (native_render) {
        int fd = open_plan();
        if (fd >= 0) {
            result = collect_plan(fd, script, args);
            close(fd);
        }
    } else {
        // Replace the process so Remotion keeps the terminal and exit code.
        execlp("node", "node", script, args, (char *)NULL);
    }
    free(args);
    return result;
}
