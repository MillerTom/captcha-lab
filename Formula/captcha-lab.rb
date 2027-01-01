class CaptchaLab < Formula
  desc "Install and test open-source CAPTCHA-solver browser extensions"
  homepage "https://github.com/MillerTom/captcha-lab"
  url "https://github.com/MillerTom/captcha-lab/releases/download/v0.4.0/captcha-lab-0.4.0.tar.gz"
  sha256 "5d5666d0542475606a91bb8709866068eedbff5d11fd3c431be12dc305ea09de"
  license "MIT"

  depends_on :macos
  depends_on "node"

  def install
    libexec.install Dir["*"]
    (bin/"captcha-lab").write <<~SH
      #!/bin/sh
      exec "#{formula_opt_bin("node")}/node" "#{opt_libexec}/src/cli.ts" "$@"
    SH
  end

  # Once a day: fetch the latest release, then reinstall the chosen extensions from it.
  service do
    run ["/bin/sh", "-c",
         "#{HOMEBREW_PREFIX}/bin/brew update --quiet && " \
         "#{HOMEBREW_PREFIX}/bin/brew upgrade millertom/captcha-lab/captcha-lab && " \
         "#{opt_bin}/captcha-lab upgrade"]
    run_type :interval
    interval 86_400
    environment_variables PATH: std_service_path_env
    log_path var/"log/captcha-lab.log"
    error_log_path var/"log/captcha-lab.log"
  end

  test do
    assert_match "deathbycaptcha-chrome", shell_output("#{bin}/captcha-lab list")
  end
end
