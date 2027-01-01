class CaptchaLab < Formula
  desc "Install and test open-source CAPTCHA-solver browser extensions"
  homepage "https://github.com/zr-opensource/captcha-lab"
  url "https://github.com/zr-opensource/captcha-lab/releases/download/v0.4.0/captcha-lab-0.4.0.tar.gz"
  sha256 "5d5666d0542475606a91bb8709866068eedbff5d11fd3c431be12dc305ea09de"
  license "MIT"
  head "https://github.com/zr-opensource/captcha-lab.git", branch: "main"

  depends_on :macos
  # Outside the default prefix there are no bottles, and Node would take hours to compile.
  # Such installs use the Node 24 or later already on PATH.
  depends_on "node" if Homebrew.default_prefix?

  def install
    # Puppeteer, from the lockfile (releases up to 0.4.0 have neither). Without Homebrew's Node, use the
    # npm already installed.
    if (buildpath/"package-lock.json").exist?
      npm = which("npm") || which("npm", ORIGINAL_PATHS)
      ENV.append_path "PATH", npm.dirname
      system npm, "ci", "--omit=dev", "--ignore-scripts"
    end
    libexec.install Dir["*"]
    (bin/"captcha-lab").write <<~SH
      #!/bin/sh
      node="#{formula_opt_bin("node")}/node"
      [ -x "$node" ] || node=node
      exec "$node" "#{opt_libexec}/src/cli.ts" "$@"
    SH
  end

  # Hourly: upgrade (--HEAD installs follow main), refresh the installer app and the chosen extensions.
  service do
    run ["/bin/sh", "-c",
         "#{HOMEBREW_PREFIX}/bin/brew update --quiet && " \
         "#{HOMEBREW_PREFIX}/bin/brew upgrade --fetch-HEAD zr-opensource/captcha-lab/captcha-lab && " \
         "/bin/sh #{opt_libexec}/scripts/make-installer-app.sh && " \
         "#{opt_bin}/captcha-lab upgrade"]
    run_type :interval
    interval 3600
    environment_variables PATH: "#{std_service_path_env}:/run/current-system/sw/bin"
    log_path var/"log/captcha-lab.log"
    error_log_path var/"log/captcha-lab.log"
  end

  test do
    assert_match "deathbycaptcha-chrome", shell_output("#{bin}/captcha-lab list")
  end
end
