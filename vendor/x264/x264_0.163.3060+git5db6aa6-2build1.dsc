-----BEGIN PGP SIGNED MESSAGE-----
Hash: SHA256

Format: 3.0 (quilt)
Source: x264
Binary: x264, libx264-163, libx264-dev
Architecture: any
Version: 2:0.163.3060+git5db6aa6-2build1
Maintainer: Debian Multimedia Maintainers <debian-multimedia@lists.debian.org>
Uploaders:  Reinhard Tartler <siretart@tauware.de>, Rico Tzschichholz <ricotz@ubuntu.com>
Homepage: https://www.videolan.org/developers/x264.html
Standards-Version: 4.5.1
Vcs-Browser: https://salsa.debian.org/multimedia-team/x264
Vcs-Git: https://salsa.debian.org/multimedia-team/x264.git
Testsuite: autopkgtest
Testsuite-Triggers: ffmpeg
Build-Depends: debhelper-compat (= 13), libavformat-dev (>= 6:9) <!stage1>, libffms2-dev <!stage1>, libgpac-dev (>= 0.5.0+svn4288~) <!stage1>, nasm (>= 2.13) [any-i386 any-amd64], pkg-config
Package-List:
 libx264-163 deb libs optional arch=any
 libx264-dev deb libdevel optional arch=any
 x264 deb graphics optional arch=any profile=!stage1
Checksums-Sha1:
 250d15139ff2bc0b0443e284487c59510a897d30 952003 x264_0.163.3060+git5db6aa6.orig.tar.gz
 c6ff73e288852b50d0c949cb392c728a8c5368d6 23500 x264_0.163.3060+git5db6aa6-2build1.debian.tar.xz
Checksums-Sha256:
 0c7a5585f1b160c91eab8114d8493e65d08d2dfdc5b5d6ae46bbe5523469df9d 952003 x264_0.163.3060+git5db6aa6.orig.tar.gz
 a27f2628796f01dbf8801269e0fe6988b62c14251f20703fb8a6c60082773706 23500 x264_0.163.3060+git5db6aa6-2build1.debian.tar.xz
Files:
 26bccf080a0c8e1b4cdd5cc6127fbc4f 952003 x264_0.163.3060+git5db6aa6.orig.tar.gz
 c5e12c7b9c798891067ea250858116aa 23500 x264_0.163.3060+git5db6aa6-2build1.debian.tar.xz

-----BEGIN PGP SIGNATURE-----

iQIzBAEBCAAdFiEEkpeKbhleSSGCX3/w808JdE6fXdkFAmImFYAACgkQ808JdE6f
Xdkwfg//Z+YoVVDoA5+pWhW8Hnt31xzc3IW2CMDc+BGMTVQjTkWggQXuJd0fkLET
ZchUIqQySMiIs7jtHqSOv2F3TV8X93k5bYhmjSTdXP5ow8B61jywbs6giqtr61Jv
ktWemjhhbiOFgczwqnmrZAjnnHSxdTrE0CQXfJn4y1Z+g0ACBm0m/h7U6l6rT2ha
B2JyMycmjx7Jx1sZSX8c036BQqgFplzgxUdhCda+Crpws8yR6OVLqbNbOdFPmvYE
9eFVv9zj6k7iDoJ+YwVwckvUuVQsCk148rzi0Aly6NUYt0M/FlEuHVCrbZhgnqGB
8p7VVRgvhSkTrbtBUnSbjqNfk+4L+texaGaNarIPqcis5DVW1R7XAwqE4T8/G7CN
3+mYAuTlqsNWqsjDVDI+POr2vEd0p4IB6invnV3FGfYg/oOVPBSM1G38EwRKwAef
uTb4WRKCfaRtC3k8tQU1nhNuJM7JSkpqAYlD+Vu+3jRV9lFHnPcIH9EZy2rvYmt3
yvdiDQ1Wda+dHCk5SLwKu0JYZPTXDWC05sZtnd4VT87XAS+f6DDLsVB5c1gNYg3P
/kpW5JtEwGCY3aIm03dWXqNYniWJaX+ynN2at22TnOd6J8eHTiCQyiqE9MIXBBy7
6KVwt8+s6C5Eft/YCVlG0rLAZOPEvx2KiLXSAJfl+tYswBOnhlg=
=7jBi
-----END PGP SIGNATURE-----
