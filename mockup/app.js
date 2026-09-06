/* ==========================================================================
   Sawaari — interactive mockup behaviour (jQuery)
   --------------------------------------------------------------------------
   This file exists to make the mockup clickable so the interaction spec is
   unambiguous. None of it ships. The React Native app reimplements these
   behaviours with React Query hooks over the service layer; what carries over
   is the *sequence* (what happens on tap, what the next screen is) and the
   copy, not this code.
   ========================================================================== */

(function ($) {
    'use strict';

    // ----------------------------------------------------------------------
    // Screen registry. Order drives Previous / Next and the flow player.
    // ----------------------------------------------------------------------
    var SCREENS = [
        {
            id: 'rider-home',
            title: 'Rider · Home',
            desc: 'Pick-up and drop, ride types with live fares, payment and promo — everything above the fold before the rider commits.'
        },
        {
            id: 'rider-searching',
            title: 'Rider · Searching',
            desc: 'The ride request is open and drivers nearby are being notified. Cancelling here costs nothing inside the grace window.'
        },
        {
            id: 'rider-assigned',
            title: 'Rider · Driver assigned',
            desc: 'Driver, vehicle and plate are confirmed, and the four-digit start OTP appears. The rider gives it to the driver at pickup.'
        },
        {
            id: 'rider-ontrip',
            title: 'Rider · On trip',
            desc: 'Live progress with the fare built up component by component, exactly as fn_calculate_fare computes it.'
        },
        {
            id: 'rider-rating',
            title: 'Rider · Rate & pay',
            desc: 'Payment confirmation, a five-star rating with quick tags, and an optional tip that goes entirely to the driver.'
        },
        {
            id: 'driver-dashboard',
            title: 'Driver · Dashboard',
            desc: 'Online toggle, the day so far, wallet float and the surge hotspot. The driver lives on this screen between rides.'
        },
        {
            id: 'driver-request',
            title: 'Driver · Ride request',
            desc: 'Fifteen seconds to accept. Take-home, not gross fare, is the headline number — that is what the driver actually decides on.'
        },
        {
            id: 'driver-active',
            title: 'Driver · Active trip',
            desc: 'OTP entry gates the start of the ride, mirroring the database rule that a trip cannot enter in_progress unverified.'
        },
        {
            id: 'driver-earnings',
            title: 'Driver · Earnings',
            desc: 'Net earnings, the commission that produced them, cash held on hand, and the trips behind the number.'
        }
    ];

    var RIDER_FLOW = ['rider-home', 'rider-searching', 'rider-assigned', 'rider-ontrip', 'rider-rating'];
    var OTP_EXPECTED = '3457';

    var current = 0;
    var timers = [];
    var playTimer = null;
    var otpBuffer = '';
    var activeStep = 2;   // 1 accepted, 2 arrived, 3 in progress, 4 completed

    // ----------------------------------------------------------------------
    // Stylised map background. Drawn rather than fetched so the mockup works
    // with no network and no map key.
    // ----------------------------------------------------------------------
    function mapSvg(seed) {
        var rnd = seededRandom(seed);
        var roads = '';
        var i;

        for (i = 0; i < 7; i++) {
            var y = 40 + rnd() * 700;
            roads += '<path d="M-20 ' + y.toFixed(0) + ' Q 120 ' + (y - 40 - rnd() * 60).toFixed(0) +
                     ' 220 ' + (y + 10).toFixed(0) + ' T 420 ' + (y - 20).toFixed(0) +
                     '" stroke="#ffffff" stroke-width="' + (i % 3 === 0 ? 12 : 6) + '" fill="none" stroke-linecap="round"/>';
        }
        for (i = 0; i < 6; i++) {
            var x = 20 + rnd() * 360;
            roads += '<path d="M' + x.toFixed(0) + ' -20 Q ' + (x + 30 - rnd() * 60).toFixed(0) + ' 240 ' +
                     (x - 10).toFixed(0) + ' 420 T ' + (x + 20).toFixed(0) + ' 880' +
                     '" stroke="#ffffff" stroke-width="' + (i % 2 === 0 ? 9 : 5) + '" fill="none" stroke-linecap="round"/>';
        }

        var blocks = '';
        for (i = 0; i < 22; i++) {
            blocks += '<rect x="' + (rnd() * 360).toFixed(0) + '" y="' + (rnd() * 800).toFixed(0) +
                      '" width="' + (26 + rnd() * 54).toFixed(0) + '" height="' + (22 + rnd() * 46).toFixed(0) +
                      '" rx="4" fill="#dfe8e3" opacity="' + (0.5 + rnd() * 0.4).toFixed(2) + '"/>';
        }

        // The Ganga, because every Patna map has it.
        var river = '<path d="M-20 120 Q 120 70 210 130 T 420 100 L 420 40 L -20 40 Z" fill="#cfe2ef" opacity=".85"/>';

        return '<svg viewBox="0 0 390 844" preserveAspectRatio="xMidYMid slice">' +
               river + blocks + roads +
               '<path d="M60 690 Q 150 560 200 470 T 300 300" stroke="#0c6b4e" stroke-width="5" fill="none" ' +
               'stroke-linecap="round" stroke-dasharray="1 11" opacity=".75"/>' +
               '</svg>';
    }

    // Deterministic pseudo-random so each map redraws identically.
    function seededRandom(seed) {
        var s = 0;
        for (var i = 0; i < seed.length; i++) { s = (s * 31 + seed.charCodeAt(i)) >>> 0; }
        return function () {
            s = (s * 1664525 + 1013904223) >>> 0;
            return s / 4294967296;
        };
    }

    function paintMaps() {
        $('.map').each(function () {
            var $m = $(this);
            if ($m.data('painted')) { return; }
            $m.prepend(mapSvg($m.attr('data-map') || 'default'));
            $m.data('painted', true);
        });
    }

    // ----------------------------------------------------------------------
    // Navigation
    // ----------------------------------------------------------------------
    function clearTimers() {
        timers.forEach(function (t) { clearInterval(t); clearTimeout(t); });
        timers = [];
    }

    function show(id) {
        var index = SCREENS.findIndex(function (s) { return s.id === id; });
        if (index < 0) { return; }

        clearTimers();
        current = index;

        $('.screen').removeClass('is-active');
        $('#' + id).addClass('is-active');
        $('.rail__item').removeClass('is-active').filter('[data-screen="' + id + '"]').addClass('is-active');
        $('#stageTitle').text(SCREENS[index].title);
        $('#stageDesc').text(SCREENS[index].desc);

        if (id === 'rider-searching') { runSearching(); }
        if (id === 'rider-assigned')  { runApproach(); }
        if (id === 'rider-ontrip')    { runTripMove(); }
        if (id === 'driver-request')  { runCountdown(); }
        if (id === 'driver-active')   { resetOtp(); }
    }

    function step(delta) {
        var next = (current + delta + SCREENS.length) % SCREENS.length;
        show(SCREENS[next].id);
    }

    $('.rail__item').on('click', function () { stopPlay(); show($(this).data('screen')); });
    $(document).on('click', '[data-goto]', function () { stopPlay(); show($(this).data('goto')); });
    $('#nextBtn').on('click', function () { stopPlay(); step(1); });
    $('#prevBtn').on('click', function () { stopPlay(); step(-1); });

    // ----------------------------------------------------------------------
    // Rider flow player
    // ----------------------------------------------------------------------
    function stopPlay() {
        if (playTimer) { clearInterval(playTimer); playTimer = null; }
        $('#playBtn').text('▶ Play rider flow');
    }

    $('#playBtn').on('click', function () {
        if (playTimer) { stopPlay(); return; }
        var i = 0;
        show(RIDER_FLOW[0]);
        $('#playBtn').text('■ Stop');
        playTimer = setInterval(function () {
            i += 1;
            if (i >= RIDER_FLOW.length) { stopPlay(); return; }
            var keep = playTimer;
            show(RIDER_FLOW[i]);
            playTimer = keep;          // show() clears screen timers, not the player
        }, 2600);
    });

    // ----------------------------------------------------------------------
    // Screen 1 — ride type selection
    // ----------------------------------------------------------------------
    $('#rideList').on('click', '.ride', function () {
        var $r = $(this);
        $('#rideList .ride').removeClass('is-selected');
        $r.addClass('is-selected');
        $('[data-goto="rider-searching"]').text('Book ' + $r.data('name') + ' · ₹' + $r.data('fare'));
    });

    // ----------------------------------------------------------------------
    // Screen 2 — searching timer
    // ----------------------------------------------------------------------
    function runSearching() {
        var seconds = 8;
        var notified = 4;
        $('#searchTimer').text('00:08');
        $('#searchCount').text(notified);

        timers.push(setInterval(function () {
            seconds += 1;
            $('#searchTimer').text('00:' + String(seconds).padStart(2, '0'));
            if (seconds % 3 === 0 && notified < 9) {
                notified += 1;
                $('#searchCount').text(notified);
            }
        }, 1000));
    }

    // ----------------------------------------------------------------------
    // Screens 3 & 4 — vehicle marker movement
    // ----------------------------------------------------------------------
    function drift($marker, from, to, seconds) {
        if (!$marker.length) { return; }
        var t = 0;
        $marker.css({ left: from.left + '%', top: from.top + '%', transition: 'left 1s linear, top 1s linear' });
        timers.push(setInterval(function () {
            t = Math.min(t + 1 / seconds, 1);
            $marker.css({
                left: (from.left + (to.left - from.left) * t).toFixed(2) + '%',
                top:  (from.top  + (to.top  - from.top)  * t).toFixed(2) + '%'
            });
        }, 1000));
    }

    function runApproach() { drift($('#approachMarker'), { left: 26, top: 45 }, { left: 51, top: 33 }, 12); }
    function runTripMove() { drift($('#tripMarker'),     { left: 60, top: 30 }, { left: 45, top: 46 }, 14); }

    // ----------------------------------------------------------------------
    // Screen 5 — rating, tags, tip
    // ----------------------------------------------------------------------
    $('#ratingStars').on('click', '.rating-star', function () {
        var score = $(this).data('score');
        $('#ratingStars .rating-star').each(function () {
            $(this).toggleClass('is-on', $(this).data('score') <= score);
        });
    });

    $(document).on('click', '.tagchip', function () { $(this).toggleClass('is-on'); });

    $('#tipRow').on('click', '.tipchip', function () {
        $('#tipRow .tipchip').removeClass('is-on');
        $(this).addClass('is-on');
    });

    // ----------------------------------------------------------------------
    // Screen 6 — online toggle
    // ----------------------------------------------------------------------
    $('#onlineToggle').on('click', function () {
        var off = $(this).toggleClass('is-off').hasClass('is-off');
        $('#onlineTitle').text(off ? "You're offline" : "You're online");
        $('#onlineSub').text(off ? 'No ride requests will reach you' : 'Taking ride requests in Patna');
    });

    // ----------------------------------------------------------------------
    // Screen 7 — 15-second accept window
    // ----------------------------------------------------------------------
    function runCountdown() {
        var CIRC = 169.6;
        var left = 15;
        var $bar = $('#countdownBar');
        var $num = $('#countdownNum');

        $num.text(left);
        $bar.attr('stroke-dashoffset', 0);

        timers.push(setInterval(function () {
            left -= 1;
            if (left < 0) { show('driver-dashboard'); return; }
            $num.text(left);
            $bar.attr('stroke-dashoffset', (CIRC * (15 - left) / 15).toFixed(1));
        }, 1000));
    }

    // ----------------------------------------------------------------------
    // Screen 8 — OTP entry gates the start of the ride
    // ----------------------------------------------------------------------
    function resetOtp() {
        otpBuffer = '';
        activeStep = 2;
        paintOtp();
        $('#otpEntry, #otpKeys').show();
        $('#activeTitle').text('Arrived at pickup');
        $('#activeSub').text('Ask Rahul for the 4-digit start OTP');
        $('#activeCta').text('Start trip').prop('disabled', true).css('opacity', .5);
        $('#driver-active .progress__seg').each(function (i) { $(this).toggleClass('is-done', i < 2); });
    }

    function paintOtp() {
        $('#otpBoxes .otp__digit').each(function (i) {
            var ch = otpBuffer[i];
            $(this).text(ch || '–')
                   .toggleClass('otp__digit--empty', !ch)
                   .toggleClass('is-focus', i === otpBuffer.length);
        });
    }

    $('#otpKeys').on('click', 'button', function () {
        var key = String($(this).data('key'));

        if (key === 'del') {
            otpBuffer = otpBuffer.slice(0, -1);
        } else if (otpBuffer.length < 4) {
            otpBuffer += key;
        }
        paintOtp();

        if (otpBuffer.length === 4) {
            if (otpBuffer === OTP_EXPECTED) {
                $('#activeSub').text('OTP verified — you can start the trip');
                $('#activeCta').prop('disabled', false).css('opacity', 1);
            } else {
                $('#activeSub').text('That OTP does not match. Ask the rider again.');
                $('#activeCta').prop('disabled', true).css('opacity', .5);
            }
        } else {
            $('#activeCta').prop('disabled', true).css('opacity', .5);
        }
    });

    $('#activeCta').on('click', function () {
        if ($(this).prop('disabled')) { return; }

        if (activeStep === 2) {
            activeStep = 3;
            $('#otpEntry, #otpKeys').hide();
            $('#activeTitle').text('Trip in progress');
            $('#activeSub').text('Driving to Patna Junction · 3.0 km');
            $('#driver-active .progress__seg').each(function (i) { $(this).toggleClass('is-done', i < 3); });
            $(this).text('Complete trip · ₹90');
        } else {
            $('#driver-active .progress__seg').addClass('is-done');
            show('driver-earnings');
        }
    });

    // ----------------------------------------------------------------------
    // Screen 9 — period tabs
    // ----------------------------------------------------------------------
    var EARNINGS = [
        { net: '₹1,187.45', sub: '12 trips · 50.8 km · 6 Sep' },
        { net: '₹7,412.60', sub: '78 trips · 331.4 km · 31 Aug – 6 Sep' },
        { net: '₹28,904.15', sub: '312 trips · 1,286 km · September' }
    ];

    $('#earningTabs').on('click', '.tab', function () {
        var i = $(this).index();
        $('#earningTabs .tab').removeClass('is-active');
        $(this).addClass('is-active');
        $('#driver-earnings .money').first().text(EARNINGS[i].net);
        $('#driver-earnings .money__sub').first().text(EARNINGS[i].sub);
    });

    // ----------------------------------------------------------------------
    // Keyboard shortcuts for reviewing the deck quickly
    // ----------------------------------------------------------------------
    $(document).on('keydown', function (e) {
        if (e.key === 'ArrowRight') { stopPlay(); step(1); }
        if (e.key === 'ArrowLeft')  { stopPlay(); step(-1); }
    });

    // ----------------------------------------------------------------------
    $(function () {
        paintMaps();
        show('rider-home');
    });

}(jQuery));
